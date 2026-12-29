/**
 * Sage Shell architecture rules gate (ADR-0549).
 *
 * One static scan over `apps/sage-shell/src`, four rules:
 *
 *  1. Every source file belongs to exactly one declared layer.
 *  2. A relative import may only cross layers along LAYER_RULES (type-only imports included:
 *     a compile-time dependency is still a dependency an agent has to load to change the file).
 *  3. No file-level cycle through value imports.
 *  4. A canonical primitive has one definition, in its home module.
 *  5. The Host runtime file list (`HOST_LIB_FILES`) covers the value-import closure of the Host
 *     entry: the materializer copies exactly that list into the profile, so a module the Host
 *     imports but the list omits is a child process that dies at import time.
 *
 * The scan is pure: it takes `{path, text}` records, so the self-test feeds it mutations
 * without touching the working tree.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, posix, relative } from 'node:path'
import { stripCommentsPreservingStrings } from './sage-product-boundary.mjs'

const SOURCE_ROOT = 'apps/sage-shell/src'

/** Path prefix → layer. Order matters: the first match wins (`product/app/` before `product/`). */
export const LAYER_PREFIXES = Object.freeze([
  ['base/', 'base'],
  ['protocol.ts', 'protocol'],
  ['domain/', 'domain'],
  ['security/', 'security'],
  ['profile/', 'profile'],
  ['persistence/', 'persistence'],
  ['host/', 'host'],
  ['appservice/', 'appservice'],
  ['product/app/', 'renderer'],
  ['product/', 'product'],
  ['web-harness/', 'web-harness'],
  ['main/', 'main'],
])

/**
 * Layer → layers it may import. A string allows the whole layer; `{layer, only}` allows the
 * listed modules of that layer and nothing else (a named seam, not a blanket permission).
 */
export const LAYER_RULES = Object.freeze({
  base: [],
  protocol: ['base'],
  domain: ['base'],
  security: ['base', 'domain'],
  profile: ['base'],
  persistence: ['base', 'domain', 'security', 'profile'],
  host: ['base', 'protocol', 'profile'],
  product: ['base', 'domain'],
  appservice: ['base', 'protocol', 'domain', 'security', 'product'],
  renderer: [
    'base',
    'domain',
    'product',
    { layer: 'appservice', only: ['appservice/contracts', 'appservice/action-confirmations'] },
  ],
  main: [
    'base',
    'protocol',
    'domain',
    'security',
    'profile',
    'persistence',
    'product',
    'appservice',
  ],
  'web-harness': ['base', 'domain', 'security', 'product', 'renderer', 'appservice'],
})

/**
 * Known rule-2 debt: `from → to` pairs that violate LAYER_RULES today. Shrink-only — an entry
 * whose import is gone must be deleted (a stale entry is a violation), and a new entry needs
 * its own decision record.
 */
export const LAYER_EXCEPTIONS = Object.freeze([
  {
    from: 'product/plugin-inventory-projection.ts',
    to: 'product/app/desktop/extensions/extensions-controller',
    reason: 'type-only import of the renderer read models; the projection types predate the layer rule',
  },
])

/** Primitive name → the one module allowed to define it. */
export const CANONICAL_PRIMITIVES = Object.freeze({
  isRecord: 'base/record.ts',
  isIso: 'base/time.ts',
  freezeDeep: 'base/freeze.ts',
  canonicalJson: 'base/canonical-json.ts',
  timeoutSignal: 'product/app/desktop/client/client-request.ts',
  identityRefusal: 'product/app/desktop/client/client-request.ts',
  nonEmpty: 'base/non-empty.ts',
  hashUrn: 'security/hash-urn.ts',
  exactString: 'base/exact-string.ts',
  exactTimestamp: 'base/exact-timestamp.ts',
  parseExactTimestamp: 'base/exact-timestamp.ts',
  inspectPlainRecord: 'security/inspect-plain-record.ts',
  exactArray: 'security/exact-array.ts',
  exactRecord: 'security/exact-record.ts',
  exactKeyRecord: 'security/exact-key-record.ts',
  sha256Hex: 'profile/digest.ts',
  asBridgeAnswer: 'main/runtime/bridge-answer.ts',
  nullableString: 'main/domain/declaration-fields.ts',
  adoptablePath: 'main/domain/declaration-fields.ts',
  compareCodeUnits: 'base/ordering.ts',
  writeAtomicBytes0600: 'persistence/atomic-json-store.ts',
  writeAtomicJson0600: 'persistence/atomic-json-store.ts',
  writeAtomicJson0600Fsync: 'persistence/atomic-json-store.ts',
  readEnvelope: 'persistence/atomic-json-store.ts',
  writeEnvelope: 'persistence/atomic-json-store.ts',
  mintId: 'persistence/atomic-json-store.ts',
  isProbeEnabled: 'base/probe-log.ts',
  isAnyProbeEnabled: 'base/probe-log.ts',
  writeProbeStderr: 'base/probe-log.ts',
  writeProbeStdout: 'base/probe-log.ts',
  emitProbeStderr: 'base/probe-log.ts',
  emitProbeStdout: 'base/probe-log.ts',
})

/** Rule 5 inputs: the Host child-process entry and the file that owns the copy list. */
const HOST_ENTRY_MODULE = 'host/index'
const HOST_LIB_LIST_FILE = 'profile/layout.ts'
const HOST_LIB_LIST = /export const HOST_LIB_FILES = \[([\s\S]*?)\] as const/u

/**
 * Documented duplicate of a canonical primitive: `file` may define `name` even though its home is
 * elsewhere. Shrink-only — an entry whose definition is gone must be deleted (a stale entry is a
 * violation), and a new entry needs its own decision record.
 */
export const PRIMITIVE_EXCEPTIONS = Object.freeze([
  {
    file: 'profile/runtime-artifact-attestation.ts',
    name: 'exactArray',
    reason: 'profile may only import base (layer rule) and exactArray needs node:util isProxy, so the security-home canonical is unreachable; duplication recorded in ADR-0569',
  },
  {
    file: 'profile/runtime-artifact-attestation.ts',
    name: 'exactKeyRecord',
    reason: 'same layer-rule constraint as exactArray: the canonical in security/ is unreachable from profile; duplication recorded in ADR-0570',
  },
])

/**
 * Semantic homomorph scan (ADR-0570): the digest-URN template shape is forbidden outside its
 * canonical home no matter what the surrounding function is named — name-based primitive rules
 * cannot catch a copy declared under a fresh name.
 */
export const FORBIDDEN_HOMOMORPHS = Object.freeze([
  {
    pattern: /urn:sage:\$\{[^}\n]+\}:sha256:\$\{/u,
    home: 'security/hash-urn.ts',
    label: 'urn:sage:<namespace>:sha256:<hex> 铸造模板',
    canonical: 'hashUrn',
  },
])

/** Retired synonym → the canonical primitive that replaced it. Declaring a retired name is a violation. */
export const RETIRED_SYNONYMS = Object.freeze({
  isRecordValue: 'isRecord',
  compareStrings: 'compareCodeUnits',
  sha256: 'sha256Hex',
  asAnswer: 'asBridgeAnswer',
})

/**
 * G-09 atomic-write debt (ADR-0572): files whose handwritten uuid-tmp/0600/wx/rename write is
 * scanned but not yet migrated. Shrink-only — migration must delete the entry, and a new copy
 * outside the canonical home is red even if it uses a fresh local helper name.
 */
export const ATOMIC_WRITE_HOME = 'persistence/atomic-json-store.ts'
export const ATOMIC_WRITE_DEBT = Object.freeze([
])

/**
 * Permanent handwritten-atomic-write exceptions (ADR-0578): files whose migration to the
 * canonical home is rejected by a recorded decision. Same discipline as the debt list —
 * an entry whose file no longer handwrites the pattern is stale and must be removed.
 */
export const ATOMIC_WRITE_EXCEPTIONS = Object.freeze([
  {
    file: 'profile/trial-root-marker.ts',
    reason: 'ADR-0578: profile may only import base and persistence already sits above profile in the layer rules — the canonical home is unreachable without a layer cycle; the marker write is deliberately tiny, exact, and pinned by symlink tests',
  },
  {
    file: 'main/commerce/commerce-session-bridge.ts',
    reason: 'ADR-0579: the listing writeback writes user-owned files, not app-store state — it preserves the existing file mode instead of forcing 0600 and must not create missing parent directories; both semantics contradict the canonical app-store primitive',
  },
])

/**
 * ADR-0580: every `dir/file` data-root relative path has exactly one literal home in
 * persistence/data-files.ts. An inline `join(root, 'dir', 'file')` pair anywhere else is a
 * second home for that fact and is forbidden — construct it through DATA_FILES.
 */
export const DATA_FILES_HOME = 'persistence/data-files.ts'
const INLINE_DATA_FILE = /join\([\w.]+, '[a-z0-9._-]+', '[a-z0-9._-]+\.(?:json|yml|log|md|v1)'\)/

/**
 * ADR-0581: one writer per data file, and a closed writer set. DATA_FILE_WRITERS in
 * persistence/data-files.ts attributes every registered data file to the module owning its
 * write implementation; UNENUMERATED_DATA_FILE_WRITERS registers the remainder that writes
 * data files outside the path registry (AW-06c scope). No other module may use the
 * canonical-write helpers. The gate verifies coverage, staleness, and that each writer
 * still carries a write signal; per-file exclusivity through deps-injected paths stays a
 * review-time property and is honestly not claimed.
 */
const WRITE_HELPER_USE = /\bwriteAtomicJson0600(?:Fsync)?\b|\bwriteAtomicBytes0600\b|\bsavePersistedArray\b|\bwriteEnvelope\b/
// SQLite stores own their write implementation through node:sqlite; recognize that signal
// for writer attribution without requiring JSON canonical helpers for DB files.
const SQLITE_WRITE_USE = /\bnew\s+DatabaseSync\s*\(/u
const REGISTRY_ENTRY = /^\s{2}(\w+):\s*'([^']+)',?\s*$/u
const UNENUMERATED_ENTRY = /^\s{2}'([^']+)',?\s*$/u

function parseRegistryBlock(text, exportName) {
  const start = text.indexOf(`export const ${exportName} = Object.freeze({`)
  if (start === -1) return null
  const rest = text.slice(start)
  const end = rest.indexOf('} as const)')
  if (end === -1) return null
  const entries = new Map()
  for (const line of rest.slice(0, end).split('\n')) {
    const match = REGISTRY_ENTRY.exec(line)
    if (match !== null) entries.set(match[1], match[2])
  }
  return entries
}

function parseUnenumeratedWriters(text) {
  const start = text.indexOf('export const UNENUMERATED_DATA_FILE_WRITERS = Object.freeze([')
  if (start === -1) return null
  const rest = text.slice(start)
  const end = rest.indexOf('])')
  if (end === -1) return null
  const entries = []
  for (const line of rest.slice(0, end).split('\n')) {
    const match = UNENUMERATED_ENTRY.exec(line)
    if (match !== null) entries.push(match[1])
  }
  return entries
}

/**
 * G-12A (ADR-0583): Single source of truth for runtime environment variable keys. Every named
 * `process.env.<NAME>`, `process.env['<NAME>']`, or injected `env.<UPPER_NAME>` read in
 * `apps/sage-shell/src` must be declared in `base/env-registry.ts` (`SAGE_ENV_REGISTRY`).
 */
export const ENV_REGISTRY_HOME = 'base/env-registry.ts'
const DIRECT_ENV_DOT = /\bprocess\.env\.([A-Za-z_][A-Za-z0-9_]*)\b/gu
const DIRECT_ENV_BRACKET = /\bprocess\.env\[\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]\s*\]/gu
const INJECTED_ENV_DOT = /\benv\.([A-Z][A-Z0-9_]+)\b/gu
const ENV_REGISTRY_ENTRY = /^\s{2}(?:['"]([A-Za-z_][A-Za-z0-9_]*)['"]|([A-Za-z_][A-Za-z0-9_]*)):\s*/u

function parseEnvRegistryKeys(text) {
  const start = text.indexOf('export const SAGE_ENV_REGISTRY = Object.freeze({')
  if (start === -1) return null
  const rest = text.slice(start)
  const end = rest.indexOf('} as const')
  if (end === -1) return null
  const keys = new Set()
  for (const line of rest.slice(0, end).split('\n')) {
    const match = ENV_REGISTRY_ENTRY.exec(line)
    if (match !== null) keys.add(match[1] ?? match[2])
  }
  return keys
}

function extractEnvReads(cleanText) {
  const names = new Set()
  for (const re of [DIRECT_ENV_DOT, DIRECT_ENV_BRACKET, INJECTED_ENV_DOT]) {
    re.lastIndex = 0
    for (const match of cleanText.matchAll(re)) names.add(match[1])
  }
  return names
}

/**
 * G-12B (ADR-0584): Runtime probe/debug flag reads and probe console lines share one primitive
 * module in `base/probe-log.ts`. Operator startup errors, `writeLog` injection seams, and JSON-RPC
 * stdout frames stay intentionally separate.
 */
export const PROBE_LOG_HOME = 'base/probe-log.ts'
const RAW_PROBE_ENV = /\bprocess\.env\.(?:SAGE_DISPATCH_PROBE|SAGE_PREPARE_DEBUG|CREDENTIAL_SEAM_PROBE|SAGE_CREDENTIAL_PROBE|SAGE_TURN_CLOSE_DEBUG)\b|\bprocess\.env\[\s*['"](?:SAGE_DISPATCH_PROBE|SAGE_PREPARE_DEBUG|CREDENTIAL_SEAM_PROBE|SAGE_CREDENTIAL_PROBE|SAGE_TURN_CLOSE_DEBUG)['"]\s*\]/u
const RAW_PROBE_CONSOLE = /\bconsole\.(?:error|log)\(\s*['"`](?:[A-Z]+-PROBE\b|\[prepare-|\[turn-close\])/u

/**
 * ADR-0560: the two directories that used to be flat. A source file directly inside one of
 * them must be on its roster; every other file lives in a registered module subdirectory.
 * The roster only shrinks: a new file goes into a module, and a composition root or entry
 * point that truly belongs at the top is added here by a recorded decision.
 */
export const MODULE_ROSTERS = Object.freeze({
  main: Object.freeze({
    topLevel: Object.freeze([
      'app-service-effects.ts',
      'app-service-inbox-runners.ts',
      'app-service-options.ts',
      'app-service-verdicts.ts',
      'app-service.ts',
      'appservice-binding.ts',
      'commerce-mcp-server.ts',
      'dto-validation.ts',
      'index.ts',
      'local-system-runners.ts',
      'main-boot-resilience.ts',
      'main-collaboration-knowledge-wiring.ts',
      'main-domain-wiring.ts',
      'main-inbox-wiring.ts',
      'main-playbook-wiring.ts',
      'main-session-satellites.ts',
      'route.ts',
    ]),
    modules: Object.freeze(['authority', 'commerce', 'diagnostics', 'domain', 'extensions', 'files', 'inbox', 'knowledge', 'market', 'matter', 'memory', 'migration', 'notification', 'observability', 'persistence', 'runtime', 'security', 'session', 'settings', 'shell', 'source', 'workspace']),
  }),
  'product/app/desktop': Object.freeze({
    topLevel: Object.freeze([
      'desktop-home-content.tsx',
      'desktop-sidebar-shell.tsx',
      'first-run-frame.tsx',
      'lifecycle-actions.ts',
      'login-page.tsx',
      'main.tsx',
      'page.tsx',
      'product-claims.ts',
      'styles-lifecycle.ts',
      'styles-overhaul.ts',
      'styles-shell.ts',
      'styles-sidebar.ts',
      'styles-ui.ts',
      'styles.ts',
    ]),
    modules: Object.freeze(['automation', 'client', 'composer', 'experts', 'extensions', 'inbox', 'knowledge', 'market', 'matter', 'session', 'settings', 'ui', 'windows', 'workspace']),
  }),
})

const SOURCE_FILE = /\.(?:ts|tsx|cts)$/u
const DECLARATION_FILE = /\.d\.ts$/u

export function layerOf(sourcePath) {
  for (const [prefix, layer] of LAYER_PREFIXES) {
    if (prefix.endsWith('/') ? sourcePath.startsWith(prefix) : sourcePath === prefix) return layer
  }
  return null
}

const STATEMENT_PATTERNS = [
  // import/export ... from 'x' — group 1 is `type` for a type-only statement.
  /\b(?:import|export)\s+(type\s+)?[^'";]*?\bfrom\s*['"]([^'"]+)['"]/gu,
]
const BARE_PATTERNS = [
  /(?:^|[;\s])import\s*['"]([^'"]+)['"]/gu,
  /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/gu,
  /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/gu,
]

/** @returns {Array<{specifier: string, typeOnly: boolean}>} */
export function extractImports(cleanText) {
  const imports = []
  if (cleanText.includes('from')) {
    for (const re of STATEMENT_PATTERNS) {
      for (const m of cleanText.matchAll(re)) imports.push({ specifier: m[2], typeOnly: m[1] !== undefined })
    }
  }
  if (cleanText.includes('import') || cleanText.includes('require')) {
    for (const re of BARE_PATTERNS) {
      for (const m of cleanText.matchAll(re)) imports.push({ specifier: m[1], typeOnly: false })
    }
  }
  return imports
}

/** Resolve a relative specifier to a source-root-relative module id (no extension). */
function resolveModule(fromPath, specifier) {
  const joined = posix.normalize(posix.join(posix.dirname(fromPath), specifier))
  return joined.replace(/\.(?:js|jsx|cjs|mjs|ts|tsx|cts)$/u, '')
}

function moduleIdOf(sourcePath) {
  return sourcePath.replace(SOURCE_FILE, '')
}

function allows(rule, targetLayer, targetModule) {
  for (const entry of rule) {
    if (typeof entry === 'string') {
      if (entry === targetLayer) return true
    } else if (entry.layer === targetLayer && entry.only.includes(targetModule)) {
      return true
    }
  }
  return false
}

/** Value-import cycles via Tarjan SCC; returns each cycle as a sorted module list. */
function findCycles(graph) {
  const index = new Map()
  const low = new Map()
  const onStack = new Set()
  const stack = []
  const cycles = []
  let counter = 0
  const visit = (root) => {
    // Iterative Tarjan: a deep import chain must not overflow the JS stack.
    const work = [{ node: root, edges: [...(graph.get(root) ?? [])], cursor: 0 }]
    index.set(root, counter); low.set(root, counter); counter += 1
    stack.push(root); onStack.add(root)
    while (work.length > 0) {
      const frame = work[work.length - 1]
      if (frame.cursor < frame.edges.length) {
        const next = frame.edges[frame.cursor]
        frame.cursor += 1
        if (!graph.has(next)) continue
        if (!index.has(next)) {
          index.set(next, counter); low.set(next, counter); counter += 1
          stack.push(next); onStack.add(next)
          work.push({ node: next, edges: [...(graph.get(next) ?? [])], cursor: 0 })
        } else if (onStack.has(next)) {
          low.set(frame.node, Math.min(low.get(frame.node), index.get(next)))
        }
        continue
      }
      work.pop()
      const parent = work[work.length - 1]
      if (parent !== undefined) low.set(parent.node, Math.min(low.get(parent.node), low.get(frame.node)))
      if (low.get(frame.node) === index.get(frame.node)) {
        const component = []
        let member
        do {
          member = stack.pop()
          onStack.delete(member)
          component.push(member)
        } while (member !== frame.node)
        if (component.length > 1 || (graph.get(frame.node) ?? new Set()).has(frame.node)) cycles.push(component.sort())
      }
    }
  }
  for (const node of graph.keys()) if (!index.has(node)) visit(node)
  return cycles
}

/**
 * Rule 5. Over-approximation is the safe side: an import TypeScript would elide still counts,
 * so the list can only be asked to carry one file too many, never one too few.
 */
function hostRuntimeViolations(files, valueGraph) {
  if (!valueGraph.has(HOST_ENTRY_MODULE)) return []
  const owner = files.find((file) => file.path === HOST_LIB_LIST_FILE)
  const declared = owner === undefined ? null : HOST_LIB_LIST.exec(stripCommentsPreservingStrings(owner.text))
  if (declared === null) {
    return [`${HOST_LIB_LIST_FILE} 没有可解析的 HOST_LIB_FILES 清单——Host 运行时闭包无从核对`]
  }
  const listed = new Set([...declared[1].matchAll(/['"]([^'"]+)['"]/gu)].map((match) => match[1]))
  const closure = new Set([HOST_ENTRY_MODULE])
  const queue = [HOST_ENTRY_MODULE]
  while (queue.length > 0) {
    for (const next of valueGraph.get(queue.pop()) ?? []) {
      if (!closure.has(next)) { closure.add(next); queue.push(next) }
    }
  }
  const violations = []
  for (const module of [...closure].sort()) {
    if (!listed.has(`${module}.js`)) {
      violations.push(
        `${module}.js 在 Host 入口的值导入闭包里，但不在 ${HOST_LIB_LIST_FILE} 的 HOST_LIB_FILES——`
        + '物化后的 profile 会缺这个文件，Host 子进程在 import 时崩溃',
      )
    }
  }
  // Files under host/ are held to "every built host file is listed" by test/layout.spec.ts;
  // anything listed from another layer must be there because the closure reaches it.
  for (const name of [...listed].sort()) {
    if (!name.startsWith('host/') && !closure.has(name.replace(/\.js$/u, ''))) {
      violations.push(`HOST_LIB_FILES 条目 ${name} 不在 Host 入口的值导入闭包里——删除该条目`)
    }
  }
  return violations
}

/** ADR-0560: top-level files match the roster; module subdirectories are registered and non-empty. */
function rosterViolations(files, rosters) {
  const violations = []
  for (const [directory, roster] of Object.entries(rosters)) {
    const prefix = `${directory}/`
    const inside = files.map((file) => file.path).filter((path) => path.startsWith(prefix)).map((path) => path.slice(prefix.length))
    const topLevel = new Set(inside.filter((rest) => !rest.includes('/')))
    const modules = new Set(inside.filter((rest) => rest.includes('/')).map((rest) => rest.slice(0, rest.indexOf('/'))))
    for (const name of [...topLevel].sort()) {
      if (!roster.topLevel.includes(name)) {
        violations.push(`${prefix}${name} 是 ${directory}/ 的新顶层文件——放进它所属的模块子目录（${roster.modules.join('、')}）；只有组合根与入口留在顶层，并须在 MODULE_ROSTERS 登记（ADR-0560）`)
      }
    }
    for (const name of roster.topLevel) {
      if (!topLevel.has(name)) violations.push(`MODULE_ROSTERS 的顶层条目 ${prefix}${name} 已无对应文件——删除该条目（名单只减不增）`)
    }
    for (const name of [...modules].sort()) {
      if (!roster.modules.includes(name)) violations.push(`${prefix}${name}/ 是未登记的模块目录——新增模块先在 MODULE_ROSTERS 登记它的名字（ADR-0560）`)
    }
    for (const name of roster.modules) {
      if (!modules.has(name)) violations.push(`MODULE_ROSTERS 的模块 ${prefix}${name}/ 没有源文件——删除该条目`)
    }
  }
  return violations
}

function hasHandwrittenAtomicWrite(cleanText) {
  return cleanText.includes('randomUUID()')
    && cleanText.includes('.tmp')
    && /\brenameSync\s*\(/u.test(cleanText)
    && /0o600/u.test(cleanText)
    && (/flag:\s*['"]wx['"]/u.test(cleanText) || /\bO_EXCL\b/u.test(cleanText))
}

const PRIMITIVE_DECL_RE_CACHE = new Map()
function declaresPrimitive(cleanText, name) {
  if (!cleanText.includes(name)) return false
  let declaration = PRIMITIVE_DECL_RE_CACHE.get(name)
  if (declaration === undefined) {
    declaration = new RegExp(
      `^[ \\t]*(?:export\\s+)?(?:(?:async\\s+)?function\\s+${name}\\b|(?:const|let|var)\\s+${name}\\s*[=:])`,
      'mu',
    )
    PRIMITIVE_DECL_RE_CACHE.set(name, declaration)
  }
  return declaration.test(cleanText)
}

/**
 * Read the current source tree, including files not yet staged for a commit.
 * @param {string} repoRoot
 * @returns {Array<{path: string, text: string}>} paths are relative to `apps/sage-shell/src`
 */
export function collectSageArchitectureFiles(repoRoot) {
  const root = join(repoRoot, SOURCE_ROOT)
  if (!existsSync(root)) return []
  return readdirSync(root, { recursive: true })
    .filter((entry) => SOURCE_FILE.test(entry) && !DECLARATION_FILE.test(entry))
    .map((entry) => {
      const absolute = join(root, entry)
      return { path: relative(root, absolute).split('\\').join('/'), text: readFileSync(absolute, 'utf8') }
    })
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}

/**
 * @param {{
 *   files: Array<{path: string, text: string}>,
 *   rules?: typeof LAYER_RULES,
 *   exceptions?: ReadonlyArray<{from: string, to: string, reason: string}>,
 *   primitives?: Readonly<Record<string, string>>,
 *   retired?: Readonly<Record<string, string>>,
 *   rosters?: Readonly<Record<string, {topLevel: ReadonlyArray<string>, modules: ReadonlyArray<string>}>>,
 * }} input
 * @returns {{passed: boolean, violations: string[], note: string}}
 */
export function checkSageArchitectureRules({
  files,
  rules = LAYER_RULES,
  exceptions = LAYER_EXCEPTIONS,
  primitives = CANONICAL_PRIMITIVES,
  primitiveExceptions = PRIMITIVE_EXCEPTIONS,
  homomorphs = FORBIDDEN_HOMOMORPHS,
  retired = RETIRED_SYNONYMS,
  rosters = MODULE_ROSTERS,
  atomicWriteDebt = ATOMIC_WRITE_DEBT,
  atomicWriteExceptions = ATOMIC_WRITE_EXCEPTIONS,
}) {
  if (!Array.isArray(files) || files.length === 0) {
    return {
      passed: false,
      violations: [`${SOURCE_ROOT} 没有可读源文件——架构规则没有可检查的对象（空射程判红，P-02）`],
      note: 'scanned 0 Sage source files',
    }
  }

  const violations = []
  const modules = new Set(files.map((file) => moduleIdOf(file.path)))
  const valueGraph = new Map([...modules].map((id) => [id, new Set()]))
  const usedExceptions = new Set()
  const usedPrimitiveExceptions = new Set()
  const usedAtomicWriteDebt = new Set()
  const atomicWriteDebtSet = new Set(atomicWriteDebt)
  const usedAtomicWriteExceptions = new Set()
  const atomicWriteExceptionFiles = new Map(atomicWriteExceptions.map((entry) => [entry.file, entry]))

  const filesByPath = new Map(files.map((file) => [file.path, file]))
  const cleanByPath = new Map()
  const getClean = (file) => {
    let clean = cleanByPath.get(file.path)
    if (clean === undefined) {
      clean = stripCommentsPreservingStrings(file.text)
      cleanByPath.set(file.path, clean)
    }
    return clean
  }
  const writerSet = (() => {
    const home = filesByPath.get(DATA_FILES_HOME)
    if (home === undefined) return new Set()
    const entries = parseRegistryBlock(home.text, 'DATA_FILE_WRITERS')
    const shared = parseRegistryBlock(home.text, 'SHARED_ROOT_FILE_WRITERS')
    const dynamic = parseRegistryBlock(home.text, 'DYNAMIC_OR_NON_DATA_ROOT_WRITERS')
    const unenumerated = parseUnenumeratedWriters(home.text)
    const set = new Set()
    if (entries !== null) for (const writer of entries.values()) { if (writer !== 'read-only') set.add(writer) }
    if (shared !== null) for (const writer of shared.values()) set.add(writer)
    if (dynamic !== null) for (const writer of dynamic.values()) set.add(writer)
    if (unenumerated !== null) for (const entry of unenumerated) set.add(entry)
    return set
  })()
  const envRegistryFile = filesByPath.get(ENV_REGISTRY_HOME)
  const envRegistryKeys = envRegistryFile === undefined
    ? null
    : parseEnvRegistryKeys(getClean(envRegistryFile))
  const primitiveEntries = Object.entries(primitives)
  const retiredEntries = Object.entries(retired)
  let crossLayerImports = 0

  for (const file of files) {
    const layer = layerOf(file.path)
    if (layer === null) {
      violations.push(`${file.path} 不属于任何已声明的层——新增顶层目录前先在 LAYER_PREFIXES 与 LAYER_RULES 登记它的依赖方向`)
      continue
    }
    const clean = getClean(file)
    const rule = rules[layer]
    for (const { specifier, typeOnly } of extractImports(clean)) {
      if (layer === 'base' && !(specifier.startsWith('./') && layerOf(resolveModule(file.path, specifier)) === 'base')) {
        violations.push(`${file.path} 导入了 ${JSON.stringify(specifier)}——base 层是零外部依赖的语言级原语，只可 import base 层内的模块`)
        continue
      }
      if (!specifier.startsWith('.')) continue
      const target = resolveModule(file.path, specifier)
      if (target.startsWith('..')) {
        violations.push(`${file.path} 的 import ${JSON.stringify(specifier)} 越出 ${SOURCE_ROOT}`)
        continue
      }
      if (!typeOnly && modules.has(target)) valueGraph.get(moduleIdOf(file.path)).add(target)
      const targetLayer = layerOf(`${target}.ts`)
      if (targetLayer === null || targetLayer === layer) continue
      crossLayerImports += 1
      if (allows(rule, targetLayer, target)) continue
      const exception = exceptions.find((entry) => entry.from === file.path && entry.to === target)
      if (exception !== undefined) {
        usedExceptions.add(exception)
        continue
      }
      violations.push(
        `${file.path} → ${target}：${layer} 层不得依赖 ${targetLayer} 层`
        + `（允许：${rule.map((entry) => (typeof entry === 'string' ? entry : `${entry.layer}[${entry.only.join(', ')}]`)).join('、') || '无'}）`,
      )
    }
    for (const [name, home] of primitiveEntries) {
      if (file.path !== home && declaresPrimitive(clean, name)) {
        const exception = primitiveExceptions.find((entry) => entry.file === file.path && entry.name === name)
        if (exception !== undefined) {
          usedPrimitiveExceptions.add(exception)
          continue
        }
        violations.push(`${file.path} 自行定义了 ${name}——它的唯一实现在 ${home}，请改为 import`)
      }
    }
    if (file.path !== ATOMIC_WRITE_HOME && hasHandwrittenAtomicWrite(clean)) {
      if (atomicWriteDebtSet.has(file.path)) {
        usedAtomicWriteDebt.add(file.path)
      } else if (atomicWriteExceptionFiles.has(file.path)) {
        usedAtomicWriteExceptions.add(file.path)
      } else {
        violations.push(`${file.path} 手写 uuid-tmp/0600/wx/rename 原子写——唯一实现是 ${ATOMIC_WRITE_HOME} 的 writeAtomicJson0600/writeAtomicJson0600Fsync/writeAtomicBytes0600；未迁移债务须登记 ATOMIC_WRITE_DEBT（ADR-0572），永久例外须登记 ATOMIC_WRITE_EXCEPTIONS（ADR-0578）`)
      }
    }
    if (file.path !== DATA_FILES_HOME && INLINE_DATA_FILE.test(clean)) {
      violations.push(`${file.path} 内联构造了数据文件相对路径（join(root, 'dir', 'file')）——每个路径的唯一字面量家在 ${DATA_FILES_HOME} 的 DATA_FILES，请改为引用（ADR-0580）`)
    }
    if (file.path !== ATOMIC_WRITE_HOME && WRITE_HELPER_USE.test(clean) && !writerSet.has(file.path)) {
      violations.push(`${file.path} 使用了 canonical 写 helper 但不在写者封闭集内——DATA_FILE_WRITERS 登记的写者模块与 UNENUMERATED_DATA_FILE_WRITERS 之外不得写数据文件（ADR-0581）`)
    }
    if (envRegistryKeys !== null && file.path !== ENV_REGISTRY_HOME) {
      for (const envName of extractEnvReads(clean)) {
        if (!envRegistryKeys.has(envName)) {
          violations.push(`${file.path} 读取了未在 ${ENV_REGISTRY_HOME} 的 SAGE_ENV_REGISTRY 登记的环境变量 ${envName}——所有运行面环境变量须先入账（ADR-0583）`)
        }
      }
    }
    if (file.path !== PROBE_LOG_HOME && RAW_PROBE_ENV.test(clean)) {
      violations.push(`${file.path} 直接读取 probe/debug 环境变量——改用 ${PROBE_LOG_HOME} 的 isProbeEnabled / isAnyProbeEnabled（ADR-0584）`)
    }
    if (file.path !== PROBE_LOG_HOME && RAW_PROBE_CONSOLE.test(clean)) {
      violations.push(`${file.path} 直接调用 console 输出 probe/debug 日志——改用 ${PROBE_LOG_HOME} 的 writeProbeStderr / writeProbeStdout / emitProbeStderr / emitProbeStdout（ADR-0584）`)
    }
    for (const { pattern, home, label, canonical } of homomorphs) {
      if (file.path !== home && pattern.test(clean)) {
        violations.push(`${file.path} 出现了${label}——唯一实现是 ${home} 的 ${canonical}（异名副本同样禁止，ADR-0570）`)
      }
    }
    for (const [name, canonical] of retiredEntries) {
      if (declaresPrimitive(clean, name)) {
        violations.push(`${file.path} 定义了已退役的同义名 ${name}——改用规范原语 ${canonical}（归属 ${primitives[canonical] ?? '未登记'}）`)
      }
    }
  }

  for (const [name, home] of primitiveEntries) {
    const homeFile = filesByPath.get(home)
    if (homeFile === undefined || !declaresPrimitive(getClean(homeFile), name)) {
      violations.push(`规范原语 ${name} 的归属模块 ${home} 不存在或未定义它`)
    }
  }
  for (const exception of exceptions) {
    if (!usedExceptions.has(exception)) {
      violations.push(`LAYER_EXCEPTIONS 条目 ${exception.from} → ${exception.to} 已无对应 import——删除该条目（豁免只减不增）`)
    }
  }
  for (const exception of primitiveExceptions) {
    if (!usedPrimitiveExceptions.has(exception)) {
      violations.push(`PRIMITIVE_EXCEPTIONS 条目 ${exception.file} 的 ${exception.name} 已无对应定义——删除该条目（豁免只减不增）`)
    }
  }
  for (const file of atomicWriteDebt) {
    if (!usedAtomicWriteDebt.has(file)) {
      violations.push(`ATOMIC_WRITE_DEBT 条目 ${file} 已无手写原子写——删除该条目（债务只减不增，ADR-0572）`)
    }
  }
  for (const entry of atomicWriteExceptions) {
    if (!usedAtomicWriteExceptions.has(entry.file)) {
      violations.push(`ATOMIC_WRITE_EXCEPTIONS 条目 ${entry.file} 已无手写原子写——删除该条目（ADR-0578）`)
    }
    if (atomicWriteDebtSet.has(entry.file)) {
      violations.push(`${entry.file} 同时登记在 ATOMIC_WRITE_DEBT 与 ATOMIC_WRITE_EXCEPTIONS——一个文件只有一个处置`)
    }
  }
  const dataFilesHome = filesByPath.get(DATA_FILES_HOME)
  const registryEntries = dataFilesHome === undefined ? null : parseRegistryBlock(dataFilesHome.text, 'DATA_FILES')
  const writerEntries = dataFilesHome === undefined ? null : parseRegistryBlock(dataFilesHome.text, 'DATA_FILE_WRITERS')
  const sharedRootWriters = dataFilesHome === undefined ? null : parseRegistryBlock(dataFilesHome.text, 'SHARED_ROOT_FILE_WRITERS')
  const dynamicOrNonDataRootWriters = dataFilesHome === undefined ? null : parseRegistryBlock(dataFilesHome.text, 'DYNAMIC_OR_NON_DATA_ROOT_WRITERS')
  const unenumeratedEntries = dataFilesHome === undefined ? null : parseUnenumeratedWriters(dataFilesHome.text)
  if (
    registryEntries === null
    || writerEntries === null
    || sharedRootWriters === null
    || dynamicOrNonDataRootWriters === null
    || unenumeratedEntries === null
  ) {
    violations.push(`${DATA_FILES_HOME} 缺少 DATA_FILES/DATA_FILE_WRITERS/SHARED_ROOT_FILE_WRITERS/DYNAMIC_OR_NON_DATA_ROOT_WRITERS/UNENUMERATED_DATA_FILE_WRITERS 注册表块——路径与写者归属只有一个家（ADR-0582）`)
  } else {
    for (const key of registryEntries.keys()) {
      if (!writerEntries.has(key)) violations.push(`DATA_FILES.${key} 没有 DATA_FILE_WRITERS 写者登记——一个数据文件只有一个写者（ADR-0581）`)
    }
    for (const [key, writer] of writerEntries) {
      if (!registryEntries.has(key)) violations.push(`DATA_FILE_WRITERS.${key} 登记的键不在 DATA_FILES 中——删除该条目（登记只随路径注册表漂移，ADR-0581）`)
      if (writer === 'read-only') continue
      const writerFile = filesByPath.get(writer)
      if (writerFile === undefined) {
        violations.push(`DATA_FILE_WRITERS.${key} 登记的写者模块 ${writer} 不存在——登记必须指向真实模块（ADR-0581）`)
      } else if (!WRITE_HELPER_USE.test(getClean(writerFile)) && !SQLITE_WRITE_USE.test(getClean(writerFile))) {
        violations.push(`DATA_FILE_WRITERS.${key} 登记的写者模块 ${writer} 已无任何写信号——登记已腐烂，重新归属或删除（ADR-0581）`)
      }
    }
    for (const [blockName, extraMap] of [
      ['SHARED_ROOT_FILE_WRITERS', sharedRootWriters],
      ['DYNAMIC_OR_NON_DATA_ROOT_WRITERS', dynamicOrNonDataRootWriters],
    ]) {
      for (const [key, writer] of extraMap) {
        const writerFile = filesByPath.get(writer)
        if (writerFile === undefined) {
          violations.push(`${blockName}.${key} 登记的写者模块 ${writer} 不存在——登记必须指向真实模块（ADR-0582）`)
        } else if (!WRITE_HELPER_USE.test(getClean(writerFile))) {
          violations.push(`${blockName}.${key} 登记的写者模块 ${writer} 已无任何写信号——删除该条目（ADR-0582）`)
        }
      }
    }
    for (const entry of unenumeratedEntries) {
      const entryFile = filesByPath.get(entry)
      if (entryFile === undefined) {
        violations.push(`UNENUMERATED_DATA_FILE_WRITERS 条目 ${entry} 不存在——删除该条目（清单只减不增，ADR-0581）`)
      } else if (!WRITE_HELPER_USE.test(getClean(entryFile))) {
        violations.push(`UNENUMERATED_DATA_FILE_WRITERS 条目 ${entry} 已不使用写 helper——删除该条目（清单只减不增，ADR-0581）`)
      }
    }
  }
  if (envRegistryKeys === null) {
    violations.push(`${ENV_REGISTRY_HOME} 缺失或不包含可解析的 SAGE_ENV_REGISTRY 注册表——运行面环境变量只有一个账本（ADR-0583）`)
  }

  for (const cycle of findCycles(valueGraph)) {
    violations.push(`值导入环：${cycle.join(' ↔ ')}`)
  }
  violations.push(...hostRuntimeViolations(files, valueGraph))
  violations.push(...rosterViolations(files, rosters))

  return {
    passed: violations.length === 0,
    violations,
    note: `scanned ${files.length} Sage source files; ${crossLayerImports} cross-layer imports checked against ${Object.keys(rules).length} layers`,
  }
}
