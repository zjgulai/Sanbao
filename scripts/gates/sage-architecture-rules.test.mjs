import test from 'node:test'
import assert from 'node:assert/strict'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  ATOMIC_WRITE_DEBT,
  CANONICAL_PRIMITIVES,
  LAYER_EXCEPTIONS,
  RETIRED_SYNONYMS,
  LAYER_PREFIXES,
  LAYER_RULES,
  MODULE_ROSTERS,
  checkSageArchitectureRules,
  collectSageArchitectureFiles,
  extractImports,
  layerOf,
} from './sage-architecture-rules.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

/** A minimal legal tree: one file per layer, every import along an allowed edge. */
function legalTree() {
  return [
    { path: 'base/record.ts', text: 'export function isRecord(value: unknown): boolean { return value !== null }\n' },
    { path: 'base/env-registry.ts', text: "export const SAGE_ENV_REGISTRY = Object.freeze({\n  SAGE_ROOT: { layer: 'main' },\n} as const)\n" },
    { path: 'protocol.ts', text: "import { isRecord } from './base/record.js'\nexport const frame = isRecord\n" },
    { path: 'domain/matter.ts', text: 'export const matter = 1\n' },
    { path: 'security/policy.ts', text: "import type { matter } from '../domain/matter.js'\nexport type P = typeof matter\n" },
    { path: 'profile/paths.ts', text: 'export const root = "/"\n' },
    { path: 'profile/layout.ts', text: "export const HOST_LIB_FILES = [\n  'host/index.js',\n  'protocol.js',\n  'base/record.js',\n] as const\n" },
    { path: 'persistence/store.ts', text: "import { root } from '../profile/paths.js'\nexport const store = root\n" },
    { path: 'host/index.ts', text: "import { frame } from '../protocol.js'\nexport const host = frame\n" },
    { path: 'product/contracts.ts', text: 'export const PATH = "/.sage/state"\n' },
    { path: 'appservice/contracts.ts', text: "import { PATH } from '../product/contracts.js'\nexport const route = PATH\n" },
    { path: 'product/app/desktop/client.ts', text: "import { route } from '../../../appservice/contracts.js'\nexport const client = route\n" },
    { path: 'main/index.ts', text: "import { route } from '../appservice/contracts.js'\nimport { store } from '../persistence/store.js'\nexport const main = [route, store]\n" },
    { path: 'persistence/data-files.ts', text: "export const DATA_FILES = Object.freeze({\n  exampleStore: 'example/store.json',\n} as const)\nexport const DATA_FILE_WRITERS = Object.freeze({\n  exampleStore: 'read-only',\n} as const)\nexport const SHARED_ROOT_FILE_WRITERS = Object.freeze({\n} as const)\nexport const DYNAMIC_OR_NON_DATA_ROOT_WRITERS = Object.freeze({\n} as const)\nexport const UNENUMERATED_DATA_FILE_WRITERS = Object.freeze([\n])\n" },
  ]
}

const NO_EXCEPTIONS = []
const NO_PRIMITIVE_EXCEPTIONS = []
const ONE_PRIMITIVE = { isRecord: 'base/record.ts' }

const NO_ROSTERS = {}

function check(files, overrides = {}) {
  return checkSageArchitectureRules({ files, exceptions: NO_EXCEPTIONS, primitives: ONE_PRIMITIVE, primitiveExceptions: NO_PRIMITIVE_EXCEPTIONS, rosters: NO_ROSTERS, atomicWriteDebt: [], atomicWriteExceptions: [], ...overrides })
}

function withFile(files, path, text) {
  return [...files.filter((file) => file.path !== path), { path, text }]
}

test('内联数据文件字面量判红，DATA_FILES 引用判绿（ADR-0580）', () => {
  const bad = withFile(legalTree(), 'main/session/example-store.ts', "import { join } from 'node:path'\nexport const f = (root) => join(root, 'sessions', 'bindings.json')\n")
  const badResult = check(bad)
  assert.ok(badResult.violations.some((v) => v.includes('内联构造了数据文件相对路径')), JSON.stringify(badResult.violations))
  const good = withFile(legalTree(), 'main/session/example-store.ts', "import { join } from 'node:path'\nimport { DATA_FILES } from '../../persistence/data-files.js'\nexport const f = (root) => join(root, DATA_FILES.sessionsBindings)\n")
  assert.deepEqual(check(good).violations, [])
})

test('合法分层树判绿', () => {
  const result = check(legalTree())
  assert.deepEqual(result.violations, [])
  assert.equal(result.passed, true)
})

test('登记的 exactArray 例外在使用中判绿', () => {
  const files = withFile(
    withFile(
      legalTree(),
      'security/exact-array.ts',
      'export function exactArray(value: unknown): readonly unknown[] | undefined { return value as readonly unknown[] }\n',
    ),
    'profile/runtime-artifact-attestation.ts',
    'export function exactArray(value: unknown): readonly unknown[] | undefined { return value as readonly unknown[] }\n',
  )
  const result = check(files, {
    primitives: { exactArray: 'security/exact-array.ts' },
    primitiveExceptions: [{ file: 'profile/runtime-artifact-attestation.ts', name: 'exactArray', reason: 'fixture' }],
  })
  assert.deepEqual(result.violations, [])
})

test('例外失效判红：文件不再定义该原语时条目必须删除', () => {
  const result = check(legalTree(), {
    primitives: { exactArray: 'security/exact-array.ts' },
    primitiveExceptions: [{ file: 'profile/runtime-artifact-attestation.ts', name: 'exactArray', reason: 'fixture' }],
  })
  assert.ok(result.violations.some((v) => v.includes('PRIMITIVE_EXCEPTIONS 条目')))
  assert.equal(result.passed, false)
})

test('未登记的 exactArray 副本判红', () => {
  const files = withFile(
    withFile(
      legalTree(),
      'security/exact-array.ts',
      'export function exactArray(value: unknown): readonly unknown[] | undefined { return value as readonly unknown[] }\n',
    ),
    'security/other.ts',
    'export function exactArray(value: unknown): readonly unknown[] | undefined { return value as readonly unknown[] }\n',
  )
  const result = check(files, { primitives: { exactArray: 'security/exact-array.ts' } })
  assert.ok(result.violations.some((v) => v.includes('security/other.ts 自行定义了 exactArray')))
  assert.equal(result.passed, false)
})

test('空射程判红（分母 0 不是绿，P-02）', () => {
  assert.equal(check([]).passed, false)
  assert.equal(checkSageArchitectureRules({ files: undefined }).passed, false)
})

test('反向依赖判红：profile 不得 import main', () => {
  const files = withFile(legalTree(), 'profile/paths.ts', "import { main } from '../main/index.js'\nexport const root = main\n")
  const result = check(files)
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('profile/paths.ts → main/index') && v.includes('profile 层不得依赖 main 层')), JSON.stringify(result.violations))
})

test('type-only 跨层 import 同样受方向约束', () => {
  const files = withFile(legalTree(), 'domain/matter.ts', "import type { P } from '../security/policy.js'\nexport const matter: P | 1 = 1\n")
  const result = check(files)
  assert.ok(result.violations.some((v) => v.includes('domain 层不得依赖 security 层')), JSON.stringify(result.violations))
})

test('限定接缝：renderer 只能经指名模块进入 appservice', () => {
  const files = [
    ...legalTree(),
    { path: 'appservice/composition.ts', text: 'export const compose = 1\n' },
    { path: 'product/app/desktop/page.tsx', text: "import { compose } from '../../../appservice/composition.js'\nexport const page = compose\n" },
  ]
  const result = check(files)
  assert.ok(result.violations.some((v) => v.includes('product/app/desktop/page.tsx → appservice/composition')), JSON.stringify(result.violations))
})

test('未登记的顶层目录判红', () => {
  const result = check([...legalTree(), { path: 'adapter/handler.ts', text: 'export const h = 1\n' }])
  assert.ok(result.violations.some((v) => v.includes('adapter/handler.ts 不属于任何已声明的层')), JSON.stringify(result.violations))
})

test('base 层出现任何 import 判红（含 node 内置）', () => {
  const files = withFile(legalTree(), 'base/record.ts', "import { join } from 'node:path'\nexport function isRecord(value: unknown): boolean { return join !== value }\n")
  const result = check(files)
  assert.ok(result.violations.some((v) => v.includes('base/record.ts 导入了') && v.includes('node:path')), JSON.stringify(result.violations))
})

test('base 层只可 import base 层内的模块（ADR-0563）', () => {
  const inside = [
    ...legalTree(),
    { path: 'base/ordering.ts', text: 'export const compareCodeUnits = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)\n' },
    { path: 'base/canonical-json.ts', text: "import { compareCodeUnits } from './ordering.js'\nexport const canonical = compareCodeUnits\n" },
  ]
  assert.deepEqual(check(inside).violations, [])

  const outward = withFile(legalTree(), 'base/record.ts', "import { matter } from '../domain/matter.js'\nexport function isRecord(value: unknown): boolean { return matter !== value }\n")
  const result = check(outward)
  assert.ok(result.violations.some((v) => v.includes('base/record.ts 导入了') && v.includes('../domain/matter.js')), JSON.stringify(result.violations))
})

test('值导入环判红；type-only 回边不成环', () => {
  const cyclic = [
    ...legalTree(),
    { path: 'main/a.ts', text: "import { b } from './b.js'\nexport const a = b\n" },
    { path: 'main/b.ts', text: "import { a } from './a.js'\nexport const b = a\n" },
  ]
  const red = check(cyclic)
  assert.ok(red.violations.some((v) => v.includes('值导入环') && v.includes('main/a') && v.includes('main/b')), JSON.stringify(red.violations))

  const typeBackEdge = withFile(cyclic, 'main/b.ts', "import type { a } from './a.js'\nexport const b: typeof a | 1 = 1\n")
  assert.deepEqual(check(typeBackEdge).violations, [])
})

test('规范原语在归属模块外重复定义判红（function 与 const 两种写法）', () => {
  for (const text of [
    'function isRecord(value: unknown): boolean { return value !== null }\nexport const client = isRecord\n',
    'const isRecord = (value: unknown): boolean => value !== null\nexport const client = isRecord\n',
    'export function isRecord(value: unknown): boolean { return value !== null }\n',
  ]) {
    const result = check(withFile(legalTree(), 'product/app/desktop/client.ts', text))
    assert.ok(result.violations.some((v) => v.includes('product/app/desktop/client.ts 自行定义了 isRecord')), text)
  }
})

test('已退役的同义名再次出现判红，并指向规范原语', () => {
  const files = withFile(legalTree(), 'main/index.ts', "import { route } from '../appservice/contracts.js'\nfunction isRecordValue(value: unknown): boolean { return value !== null }\nexport const main = [route, isRecordValue]\n")
  const result = check(files, { retired: { isRecordValue: 'isRecord' } })
  assert.ok(result.violations.some((v) => v.includes('main/index.ts 定义了已退役的同义名 isRecordValue') && v.includes('isRecord')), JSON.stringify(result.violations))
  assert.deepEqual(check(legalTree(), { retired: { isRecordValue: 'isRecord' } }).violations, [])
})

test('手写 uuid-tmp 原子写在债务名单外判红；登记与过期条目都受控', () => {
  const copy = "import { randomUUID } from 'node:crypto'\nimport { renameSync, writeFileSync } from 'node:fs'\nconst tmp = `x.${randomUUID()}.tmp`\nwriteFileSync(tmp, '{}', { mode: 0o600, flag: 'wx' })\nrenameSync(tmp, 'x')\nexport const main = 1\n"
  const files = withFile(legalTree(), 'main/index.ts', copy)
  const red = check(files)
  assert.ok(red.violations.some((v) => v.includes('main/index.ts 手写 uuid-tmp/0600/wx/rename 原子写')), JSON.stringify(red.violations))
  assert.deepEqual(check(files, { atomicWriteDebt: ['main/index.ts'] }).violations, [])
  const stale = check(legalTree(), { atomicWriteDebt: ['main/index.ts'] })
  assert.ok(stale.violations.some((v) => v.includes('ATOMIC_WRITE_DEBT 条目 main/index.ts 已无手写原子写')), JSON.stringify(stale.violations))
  const exception = { file: 'main/index.ts', reason: 'test exception' }
  assert.deepEqual(check(files, { atomicWriteExceptions: [exception] }).violations, [])
  const staleException = check(legalTree(), { atomicWriteExceptions: [exception] })
  assert.ok(staleException.violations.some((v) => v.includes('ATOMIC_WRITE_EXCEPTIONS 条目 main/index.ts 已无手写原子写')), JSON.stringify(staleException.violations))
  const doubleRegistered = check(files, { atomicWriteDebt: ['main/index.ts'], atomicWriteExceptions: [exception] })
  assert.ok(doubleRegistered.violations.some((v) => v.includes('同时登记在 ATOMIC_WRITE_DEBT 与 ATOMIC_WRITE_EXCEPTIONS')), JSON.stringify(doubleRegistered.violations))
})

test('原子写债务名单自洽：无重复且按路径排序', () => {
  assert.equal(new Set(ATOMIC_WRITE_DEBT).size, ATOMIC_WRITE_DEBT.length)
  assert.deepEqual([...ATOMIC_WRITE_DEBT].sort(), [...ATOMIC_WRITE_DEBT])
})

test('规范原语的归属模块缺失或未定义它判红', () => {
  const missing = check(legalTree().filter((file) => !['base/record.ts', 'protocol.ts', 'host/index.ts', 'profile/layout.ts'].includes(file.path)))
  assert.ok(missing.violations.some((v) => v.includes('归属模块 base/record.ts 不存在或未定义它')), JSON.stringify(missing.violations))
})

test('注释与字符串里的 import / 定义不误报', () => {
  const files = withFile(
    legalTree(),
    'profile/paths.ts',
    "// import { main } from '../main/index.js'\n/* function isRecord() {} */\nexport const root = \"function isRecord() {}\"\n",
  )
  assert.deepEqual(check(files).violations, [])
})

test('豁免条目命中时放行，过期条目判红（只减不增）', () => {
  const files = [
    ...withFile(legalTree(), 'profile/paths.ts', "import { leaf } from '../main/leaf.js'\nexport const root = leaf\n"),
    { path: 'main/leaf.ts', text: 'export const leaf = "/"\n' },
  ]
  const exception = { from: 'profile/paths.ts', to: 'main/leaf', reason: 'fixture' }
  assert.equal(check(files).passed, false)
  assert.deepEqual(check(files, { exceptions: [exception] }).violations, [])

  const stale = check(legalTree(), { exceptions: [exception] })
  assert.ok(stale.violations.some((v) => v.includes('已无对应 import')), JSON.stringify(stale.violations))
})

test('Host 运行时闭包：被 Host 入口值导入却不在 HOST_LIB_FILES 的模块判红', () => {
  const layout = (names) => `export const HOST_LIB_FILES = [\n${names.map((name) => `  '${name}',`).join('\n')}\n] as const\n`
  const tree = (names) => [
    ...legalTree().filter((file) => file.path !== 'host/index.ts' && file.path !== 'profile/layout.ts'),
    { path: 'host/index.ts', text: "import { frame } from '../protocol.js'\nimport { root } from '../profile/paths.js'\nimport type { H } from './handler.js'\nexport const host: H | unknown = [frame, root]\n" },
    { path: 'host/handler.ts', text: 'export interface H { readonly ok: true }\n' },
    { path: 'profile/layout.ts', text: layout(names) },
  ]
  const complete = ['host/index.js', 'host/handler.js', 'protocol.js', 'profile/paths.js', 'base/record.js']
  assert.deepEqual(check(tree(complete)).violations, [])

  // base/record.js is reached only transitively (host → protocol → base): the list must still carry it.
  const missing = check(tree(complete.filter((name) => name !== 'base/record.js')))
  assert.ok(missing.violations.some((v) => v.includes('base/record.js 在 Host 入口的值导入闭包里')), JSON.stringify(missing.violations))

  const stale = check(tree([...complete, 'profile/unused.js']))
  assert.ok(stale.violations.some((v) => v.includes('HOST_LIB_FILES 条目 profile/unused.js 不在')), JSON.stringify(stale.violations))

  const unparseable = check(withFile(tree(complete), 'profile/layout.ts', 'export const OTHER = []\n'))
  assert.ok(unparseable.violations.some((v) => v.includes('没有可解析的 HOST_LIB_FILES 清单')), JSON.stringify(unparseable.violations))
})

test('模块名单：新顶层文件、未登记模块目录、过期条目都判红（ADR-0560）', () => {
  const rosters = { main: { topLevel: ['index.ts'], modules: ['session'] } }
  const tree = [...legalTree(), { path: 'main/session/send.ts', text: 'export const send = 1\n' }]
  assert.deepEqual(check(tree, { rosters }).violations, [])

  const newTopLevel = check([...tree, { path: 'main/helper.ts', text: 'export const helper = 1\n' }], { rosters })
  assert.ok(newTopLevel.violations.some((v) => v.includes('main/helper.ts 是 main/ 的新顶层文件')), JSON.stringify(newTopLevel.violations))

  const newModule = check([...tree, { path: 'main/billing/store.ts', text: 'export const store = 1\n' }], { rosters })
  assert.ok(newModule.violations.some((v) => v.includes('main/billing/ 是未登记的模块目录')), JSON.stringify(newModule.violations))

  const staleFile = check(tree, { rosters: { main: { topLevel: ['index.ts', 'gone.ts'], modules: ['session'] } } })
  assert.ok(staleFile.violations.some((v) => v.includes('main/gone.ts 已无对应文件')), JSON.stringify(staleFile.violations))

  const emptyModule = check(tree, { rosters: { main: { topLevel: ['index.ts'], modules: ['session', 'ghost'] } } })
  assert.ok(emptyModule.violations.some((v) => v.includes('main/ghost/ 没有源文件')), JSON.stringify(emptyModule.violations))

  // A file two levels down still belongs to its first-level module.
  const nested = check([...tree, { path: 'main/session/prompt/send.ts', text: 'export const deep = 1\n' }], { rosters })
  assert.deepEqual(nested.violations, [])
})

test('模块名单自洽：条目无重复，名单覆盖 main 与 desktop', () => {
  assert.deepEqual(Object.keys(MODULE_ROSTERS).sort(), ['main', 'product/app/desktop'])
  for (const roster of Object.values(MODULE_ROSTERS)) {
    assert.equal(new Set(roster.topLevel).size, roster.topLevel.length)
    assert.equal(new Set(roster.modules).size, roster.modules.length)
    assert.ok(roster.topLevel.length > 0 && roster.modules.length > 0)
  }
})

test('import 提取覆盖 from / 副作用 / 动态 / require，并识别 type-only', () => {
  const imports = extractImports([
    "import { a } from './a.js'",
    "import type { B } from './b.js'",
    "export { c } from './c.js'",
    "export type { D } from './d.js'",
    "import './e.js'",
    "const f = await import('./f.js')",
    "const g = require('./g.cjs')",
    "import {\n  h,\n  i,\n} from './h.js'",
  ].join('\n'))
  assert.deepEqual(
    imports.map((entry) => `${entry.specifier}:${entry.typeOnly ? 'type' : 'value'}`).sort(),
    ['./a.js:value', './b.js:type', './c.js:value', './d.js:type', './e.js:value', './f.js:value', './g.cjs:value', './h.js:value'],
  )
})

test('层表自洽：每层都有规则，规则只引用已声明的层，且层间允许关系无环', () => {
  const layers = new Set(LAYER_PREFIXES.map(([, layer]) => layer))
  assert.deepEqual([...layers].sort(), Object.keys(LAYER_RULES).sort())
  const edges = new Map()
  for (const [layer, rule] of Object.entries(LAYER_RULES)) {
    const targets = rule.map((entry) => (typeof entry === 'string' ? entry : entry.layer))
    for (const target of targets) assert.ok(layers.has(target), `${layer} → ${target}`)
    edges.set(layer, targets)
  }
  // 层间允许关系必须是 DAG：任何一层都不得经允许边回到自己。
  const state = new Map()
  const visit = (layer, trail) => {
    if (state.get(layer) === 'done') return
    assert.notEqual(state.get(layer), 'open', `层间允许关系成环：${[...trail, layer].join(' → ')}`)
    state.set(layer, 'open')
    for (const target of edges.get(layer)) visit(target, [...trail, layer])
    state.set(layer, 'done')
  }
  for (const layer of layers) visit(layer, [])
  assert.equal(layerOf('product/app/desktop/page.tsx'), 'renderer')
  assert.equal(layerOf('product/contracts.ts'), 'product')
  assert.equal(layerOf('protocol.ts'), 'protocol')
  assert.equal(layerOf('unknown/x.ts'), null)
})

test('当前仓库源码树满足全部架构规则（真实射程非空）', () => {
  const files = collectSageArchitectureFiles(repoRoot)
  assert.ok(files.length > 100, `射程异常：只读到 ${files.length} 个源文件`)
  const result = checkSageArchitectureRules({ files })
  assert.deepEqual(result.violations, [])
  for (const exception of LAYER_EXCEPTIONS) assert.ok(exception.reason.length > 0)
  for (const home of Object.values(CANONICAL_PRIMITIVES)) assert.ok(files.some((file) => file.path === home), home)
  for (const canonical of Object.values(RETIRED_SYNONYMS)) assert.ok(canonical in CANONICAL_PRIMITIVES, canonical)
})

test('DATA_FILES 键缺少写者登记判红（ADR-0581）', () => {
  const files = withFile(
    legalTree(),
    'persistence/data-files.ts',
    "export const DATA_FILES = Object.freeze({\n  exampleStore: 'example/store.json',\n  orphanFile: 'example/orphan.json',\n} as const)\nexport const DATA_FILE_WRITERS = Object.freeze({\n  exampleStore: 'read-only',\n} as const)\nexport const SHARED_ROOT_FILE_WRITERS = Object.freeze({\n} as const)\nexport const DYNAMIC_OR_NON_DATA_ROOT_WRITERS = Object.freeze({\n} as const)\nexport const UNENUMERATED_DATA_FILE_WRITERS = Object.freeze([\n])\n",
  )
  const result = check(files)
  assert.ok(result.violations.some((v) => v.includes('orphanFile') && v.includes('没有 DATA_FILE_WRITERS 写者登记')), JSON.stringify(result.violations))
})

test('写者登记的键不在 DATA_FILES 中判红（ADR-0581）', () => {
  const files = withFile(
    legalTree(),
    'persistence/data-files.ts',
    "export const DATA_FILES = Object.freeze({\n  exampleStore: 'example/store.json',\n} as const)\nexport const DATA_FILE_WRITERS = Object.freeze({\n  exampleStore: 'read-only',\n  staleKey: 'main/session/example-store.ts',\n} as const)\nexport const SHARED_ROOT_FILE_WRITERS = Object.freeze({\n} as const)\nexport const DYNAMIC_OR_NON_DATA_ROOT_WRITERS = Object.freeze({\n} as const)\nexport const UNENUMERATED_DATA_FILE_WRITERS = Object.freeze([\n])\n",
  )
  const result = check(files)
  assert.ok(result.violations.some((v) => v.includes('staleKey') && v.includes('不在 DATA_FILES 中')), JSON.stringify(result.violations))
})

test('登记的写者模块不存在或无写信号判红（ADR-0581）', () => {
  const missing = withFile(
    legalTree(),
    'persistence/data-files.ts',
    "export const DATA_FILES = Object.freeze({\n  exampleStore: 'example/store.json',\n} as const)\nexport const DATA_FILE_WRITERS = Object.freeze({\n  exampleStore: 'main/session/nonexistent-store.ts',\n} as const)\nexport const SHARED_ROOT_FILE_WRITERS = Object.freeze({\n} as const)\nexport const DYNAMIC_OR_NON_DATA_ROOT_WRITERS = Object.freeze({\n} as const)\nexport const UNENUMERATED_DATA_FILE_WRITERS = Object.freeze([\n])\n",
  )
  const missingResult = check(missing)
  assert.ok(missingResult.violations.some((v) => v.includes('nonexistent-store.ts') && v.includes('不存在')), JSON.stringify(missingResult.violations))

  const noSignal = withFile(
    withFile(
      legalTree(),
      'persistence/data-files.ts',
      "export const DATA_FILES = Object.freeze({\n  exampleStore: 'example/store.json',\n} as const)\nexport const DATA_FILE_WRITERS = Object.freeze({\n  exampleStore: 'main/session/example-store.ts',\n} as const)\nexport const SHARED_ROOT_FILE_WRITERS = Object.freeze({\n} as const)\nexport const DYNAMIC_OR_NON_DATA_ROOT_WRITERS = Object.freeze({\n} as const)\nexport const UNENUMERATED_DATA_FILE_WRITERS = Object.freeze([\n])\n",
    ),
    'main/session/example-store.ts',
    'export const x = 1\n',
  )
  const noSignalResult = check(noSignal)
  assert.ok(noSignalResult.violations.some((v) => v.includes('example-store.ts') && v.includes('写信号')), JSON.stringify(noSignalResult.violations))
})

test('封闭集外模块使用写 helper 判红，登记写者判绿（ADR-0581）', () => {
  const registry = "export const DATA_FILES = Object.freeze({\n  exampleStore: 'example/store.json',\n} as const)\nexport const DATA_FILE_WRITERS = Object.freeze({\n  exampleStore: 'main/session/example-store.ts',\n} as const)\nexport const SHARED_ROOT_FILE_WRITERS = Object.freeze({\n} as const)\nexport const DYNAMIC_OR_NON_DATA_ROOT_WRITERS = Object.freeze({\n} as const)\nexport const UNENUMERATED_DATA_FILE_WRITERS = Object.freeze([\n])\n"
  const bad = withFile(
    withFile(legalTree(), 'persistence/data-files.ts', registry),
    'main/session/example-store.ts',
    "import { writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'\nexport const w = writeAtomicJson0600\n",
  )
  // example-store.ts IS the registered writer — green on the writer rule even though it uses helpers
  const goodResult = check(bad)
  assert.ok(!goodResult.violations.some((v) => v.includes('写者封闭集')), JSON.stringify(goodResult.violations))

  const intruder = withFile(
    bad,
    'main/session/intruder.ts',
    "import { writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'\nexport const w = writeAtomicJson0600\n",
  )
  const badResult = check(intruder)
  assert.ok(badResult.violations.some((v) => v.includes('intruder.ts') && v.includes('写者封闭集')), JSON.stringify(badResult.violations))
})

test('UNENUMERATED 条目腐烂判红，使用中判绿（ADR-0581）', () => {
  const registry = "export const DATA_FILES = Object.freeze({\n  exampleStore: 'example/store.json',\n} as const)\nexport const DATA_FILE_WRITERS = Object.freeze({\n  exampleStore: 'read-only',\n} as const)\nexport const SHARED_ROOT_FILE_WRITERS = Object.freeze({\n} as const)\nexport const DYNAMIC_OR_NON_DATA_ROOT_WRITERS = Object.freeze({\n} as const)\nexport const UNENUMERATED_DATA_FILE_WRITERS = Object.freeze([\n  'main/session/legacy-writer.ts',\n])\n"
  const stale = withFile(legalTree(), 'persistence/data-files.ts', registry)
  const staleResult = check(stale)
  assert.ok(staleResult.violations.some((v) => v.includes('legacy-writer.ts') && v.includes('不存在')), JSON.stringify(staleResult.violations))

  const active = withFile(
    stale,
    'main/session/legacy-writer.ts',
    "import { writeEnvelope } from '../../persistence/atomic-json-store.js'\nexport const w = writeEnvelope\n",
  )
  const activeResult = check(active)
  assert.ok(!activeResult.violations.some((v) => v.includes('legacy-writer.ts')), JSON.stringify(activeResult.violations))
})

test('SHARED_ROOT_FILE_WRITERS 与 DYNAMIC_OR_NON_DATA_ROOT_WRITERS 合法判绿，腐烂判红（ADR-0582）', () => {
  const registry = "export const DATA_FILES = Object.freeze({\n  exampleStore: 'example/store.json',\n} as const)\nexport const DATA_FILE_WRITERS = Object.freeze({\n  exampleStore: 'read-only',\n} as const)\nexport const SHARED_ROOT_FILE_WRITERS = Object.freeze({\n  patchWriter: 'main/extensions/mcp.ts',\n} as const)\nexport const DYNAMIC_OR_NON_DATA_ROOT_WRITERS = Object.freeze({\n  logWriter: 'main/shell/safe-mode.ts',\n} as const)\nexport const UNENUMERATED_DATA_FILE_WRITERS = Object.freeze([\n])\n"
  const stale = withFile(legalTree(), 'persistence/data-files.ts', registry)
  const staleRes = check(stale)
  assert.ok(staleRes.violations.some((v) => v.includes('SHARED_ROOT_FILE_WRITERS.patchWriter') && v.includes('不存在')), JSON.stringify(staleRes.violations))
  assert.ok(staleRes.violations.some((v) => v.includes('DYNAMIC_OR_NON_DATA_ROOT_WRITERS.logWriter') && v.includes('不存在')), JSON.stringify(staleRes.violations))

  const wired = withFile(
    withFile(
      stale,
      'main/extensions/mcp.ts',
      "import { writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'\nexport const w = writeAtomicJson0600\n",
    ),
    'main/shell/safe-mode.ts',
    "import { writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'\nexport const w = writeAtomicJson0600\n",
  )
  const okRes = check(wired)
  assert.ok(!okRes.violations.some((v) => v.includes('SHARED_ROOT_FILE_WRITERS') || v.includes('DYNAMIC_OR_NON_DATA_ROOT_WRITERS') || v.includes('写者封闭集')), JSON.stringify(okRes.violations))
})

test('未登记的运行面环境变量判红，登记后判绿，缺 SAGE_ENV_REGISTRY 判红（ADR-0583）', () => {
  const missingRegistry = check(legalTree().filter((f) => f.path !== 'base/env-registry.ts'))
  assert.ok(missingRegistry.violations.some((v) => v.includes('base/env-registry.ts 缺失')), JSON.stringify(missingRegistry.violations))

  const unregDirect = withFile(
    legalTree(),
    'main/session/probe-leak.ts',
    'export const flag = process.env.SAGE_UNREGISTERED_FLAG === "1"\n',
  )
  const unregDirectRes = check(unregDirect)
  assert.ok(unregDirectRes.violations.some((v) => v.includes('SAGE_UNREGISTERED_FLAG') && v.includes('SAGE_ENV_REGISTRY')), JSON.stringify(unregDirectRes.violations))

  const unregBracket = withFile(
    legalTree(),
    'main/session/probe-bracket.ts',
    "export const flag = process.env['SAGE_UNREGISTERED_BRACKET']\n",
  )
  assert.ok(check(unregBracket).violations.some((v) => v.includes('SAGE_UNREGISTERED_BRACKET')), 'bracket read must be flagged')

  const unregInjected = withFile(
    legalTree(),
    'main/session/probe-injected.ts',
    'export function read(env: Record<string, string | undefined>) { return env.SAGE_UNREGISTERED_INJECTED }\n',
  )
  assert.ok(check(unregInjected).violations.some((v) => v.includes('SAGE_UNREGISTERED_INJECTED')), 'injected read must be flagged')

  const registered = withFile(
    unregDirect,
    'base/env-registry.ts',
    "export const SAGE_ENV_REGISTRY = Object.freeze({\n  SAGE_ROOT: { layer: 'main' },\n  SAGE_UNREGISTERED_FLAG: { layer: 'main' },\n} as const)\n",
  )
  assert.deepEqual(check(registered).violations, [])
})

test('probe/debug 开关直读与裸 console 输出判红，走 base/probe-log.ts 判绿（ADR-0584）', () => {
  const baseWithEnv = withFile(
    legalTree(),
    'base/env-registry.ts',
    "export const SAGE_ENV_REGISTRY = Object.freeze({\n  SAGE_ROOT: { layer: 'main' },\n  SAGE_DISPATCH_PROBE: { layer: 'cross-layer' },\n} as const)\n",
  )
  const rawEnv = withFile(
    baseWithEnv,
    'main/session/raw-probe-env.ts',
    "export const p = process.env.SAGE_DISPATCH_PROBE === '1'\n",
  )
  assert.ok(check(rawEnv).violations.some((v) => v.includes('base/probe-log.ts') && v.includes('isProbeEnabled')), 'raw probe env read must be rejected')

  const rawConsole = withFile(
    baseWithEnv,
    'main/session/raw-probe-log.ts',
    "export function log() { console.error('[turn-close] bad'); console.log('DESCRIBE-PROBE', '{}') }\n",
  )
  assert.ok(check(rawConsole).violations.some((v) => v.includes('base/probe-log.ts') && v.includes('writeProbeStderr')), 'raw probe console log must be rejected')

  const viaProbeLog = withFile(
    withFile(
      baseWithEnv,
      'base/probe-log.ts',
      "export const isProbeEnabled = () => false\nexport const writeProbeStderr = () => undefined\n",
    ),
    'main/session/clean-probe.ts',
    "import { isProbeEnabled, writeProbeStderr } from '../../base/probe-log.js'\nexport function run() { if (isProbeEnabled('SAGE_DISPATCH_PROBE')) writeProbeStderr('SELECT-PROBE', '{}') }\n",
  )
  assert.deepEqual(check(viaProbeLog).violations, [])
})

test('web-harness 层只许单向消费产品与渲染层，禁止任何生产层反向依赖 web-harness（ADR-0689）', () => {
  const allowed = [
    ...legalTree(),
    {
      path: 'web-harness/main.tsx',
      text: "import { client } from '../product/app/desktop/client.js'\nimport { PATH } from '../product/contracts.js'\nexport const mount = [client, PATH]\n",
    },
  ]
  assert.deepEqual(check(allowed).violations, [])

  const rendererReverse = withFile(
    allowed,
    'product/app/desktop/client.ts',
    "import { mount } from '../../../web-harness/main.js'\nexport const client = mount\n",
  )
  assert.ok(
    check(rendererReverse).violations.some((v) => v.includes('renderer 层不得依赖 web-harness 层')),
    'renderer importing web-harness must be rejected',
  )

  const mainReverse = withFile(
    allowed,
    'main/index.ts',
    "import { mount } from '../web-harness/main.js'\nexport const main = mount\n",
  )
  assert.ok(
    check(mainReverse).violations.some((v) => v.includes('main 层不得依赖 web-harness 层')),
    'main importing web-harness must be rejected',
  )
})
