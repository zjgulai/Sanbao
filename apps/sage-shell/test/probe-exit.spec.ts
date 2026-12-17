/**
 * 探针退出链的反向自测（窗口探针泄漏，2026-10-20）。
 * 只证明：写结果失败时，销毁窗口与退出仍然发生；判据必须走探针实际 import 的模块（P-74）。
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import ts from 'typescript'

import { exitProbe, guardProbeStdio } from './support/probe-exit.mjs'
import { ELECTRON_SPECS } from '../vitest.electron.config.js'

const PROBES = [
  'test/support/desktop-send-probe.mjs',
  'test/support/desktop-first-run-probe.mjs',
  'test/support/desktop-experts-window-probe.mjs',
  'test/support/session-control-real-probe.mjs',
  'test/support/all-pages-sweep-probe.mjs',
  'test/support/excel-diff-real-probe.mjs',
]

/**
 * 真正**调用** guardProbeStdio 的探针。
 *
 * experts 不在其列：它不 import `lib/main/index.js`，因此没有
 * `child.stdout.pipe(process.stdout)`（host-process.ts:198）这条路径，
 * 不需要守卫。给它加 import 而不调用是死代码，已移除。
 */
const GUARDED_PROBES = [
  'test/support/desktop-send-probe.mjs',
  'test/support/desktop-first-run-probe.mjs',
  'test/support/session-control-real-probe.mjs',
  'test/support/all-pages-sweep-probe.mjs',
  'test/support/excel-diff-real-probe.mjs',
]

/**
 * 判据：finish() 触达的所有 fd-1 / stdout / stderr 写，必须在 exitProbe 的
 * writeStdout 回调内。前几版都窄于断言范围（P-74）：字符串、行首、文本先后、
 * 只扫 finish 体。本版覆盖：writeFileSync 及别名/fs.x/fs['x']、常量 fd、
 * process.stdout/stderr.write、console.*、模块级 helper（≤2 跳）、
 * writeStdout 用标识符传入。不覆盖跨模块函数与任意表达式 fd。
 */
type FdValue = number | 'other' | 'path'

function fd1WritesInsideWriteStdout(source: string) {
  const file = ts.createSourceFile('probe.mjs', source, ts.ScriptTarget.ESNext, true, ts.ScriptKind.JS)

  const functions = new Map<string, ts.FunctionLikeDeclaration>()
  const variableValues = new Map<string, ts.Expression[]>()
  const aliases = new Set<string>(['writeFileSync'])
  const aliasCandidates: Array<{ readonly name: string, readonly init: ts.Expression }> = []

  const addFunction = (name: string | undefined, node: ts.FunctionLikeDeclaration): void => {
    if (name !== undefined && name.length > 0 && !functions.has(name)) functions.set(name, node)
  }
  const addValue = (name: string | undefined, value: ts.Expression | undefined): void => {
    if (name === undefined || value === undefined) return
    const list = variableValues.get(name) ?? []
    list.push(value)
    variableValues.set(name, list)
  }

  const collect = (node: ts.Node): void => {
    if (ts.isFunctionDeclaration(node)) addFunction(node.name?.text, node)
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      const init = node.initializer
      if (init !== undefined && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) addFunction(node.name.text, init)
      addValue(node.name.text, init)
      if (init !== undefined) aliasCandidates.push({ name: node.name.text, init })
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
      && ts.isIdentifier(node.left)) addValue(node.left.text, node.right)
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)
      && (node.moduleSpecifier.text === 'node:fs' || node.moduleSpecifier.text === 'fs')) {
      const bindings = node.importClause?.namedBindings
      if (bindings !== undefined && ts.isNamedImports(bindings)) {
        for (const el of bindings.elements) {
          if (el.propertyName?.text === 'writeFileSync' || el.name.text === 'writeFileSync') aliases.add(el.name.text)
        }
      }
    }
    ts.forEachChild(node, collect)
  }
  collect(file)

  const isWriteFileSyncRef = (expr: ts.Expression): boolean => {
    if (ts.isIdentifier(expr)) return aliases.has(expr.text)
    if (ts.isPropertyAccessExpression(expr)) return expr.name.text === 'writeFileSync'
    return ts.isElementAccessExpression(expr) && ts.isStringLiteral(expr.argumentExpression)
      && expr.argumentExpression.text === 'writeFileSync'
  }
  // 别名链最多展开三轮；本仓探针只有一跳。
  for (let pass = 0; pass < 3; pass++) {
    let changed = false
    for (const candidate of aliasCandidates) {
      if (!aliases.has(candidate.name) && isWriteFileSyncRef(candidate.init)) {
        aliases.add(candidate.name)
        changed = true
      }
    }
    if (!changed) break
  }

  const isProcessStream = (expr: ts.Expression, stream: 'stdout' | 'stderr'): boolean =>
    ts.isPropertyAccessExpression(expr) && expr.name.text === stream
    && ts.isIdentifier(expr.expression) && expr.expression.text === 'process'

  const resolveFd = (expr: ts.Expression | undefined, depth = 0): FdValue => {
    if (expr === undefined || depth > 3) return 'path'
    if (ts.isNumericLiteral(expr)) return Number(expr.text)
    if (ts.isParenthesizedExpression(expr)) return resolveFd(expr.expression, depth + 1)
    if (ts.isIdentifier(expr)) {
      const values = variableValues.get(expr.text)
      if (values === undefined) return 'path'
      const resolved = values.map((value) => resolveFd(value, depth + 1))
      if (resolved.includes(1)) return 1
      const numeric = resolved.find((value): value is number => typeof value === 'number')
      if (numeric !== undefined) return numeric
      return resolved.includes('other') ? 'other' : 'path'
    }
    if (ts.isPropertyAccessExpression(expr)) {
      if (expr.name.text === 'fd' && isProcessStream(expr.expression, 'stdout')) return 1
      if (expr.name.text === 'fd' && isProcessStream(expr.expression, 'stderr')) return 2
      return 'path'
    }
    if (ts.isCallExpression(expr)) {
      const callee = expr.expression
      const opens = (ts.isIdentifier(callee) && (callee.text === 'openSync' || callee.text === 'open'))
        || (ts.isPropertyAccessExpression(callee) && (callee.name.text === 'openSync' || callee.name.text === 'open'))
      return opens ? 'other' : 'path'
    }
    return 'path'
  }

  const calleeName = (expr: ts.Expression): string | null => {
    if (ts.isIdentifier(expr)) return expr.text
    if (ts.isPropertyAccessExpression(expr)) return expr.name.text
    if (ts.isElementAccessExpression(expr) && ts.isStringLiteral(expr.argumentExpression)) return expr.argumentExpression.text
    return null
  }

  const isWriteFileSyncCall = (callee: ts.Expression): boolean =>
    ts.isIdentifier(callee) ? aliases.has(callee.text) : calleeName(callee) === 'writeFileSync'

  const isStdioWrite = (node: ts.CallExpression): boolean => {
    const callee = node.expression
    if (isWriteFileSyncCall(callee)) return resolveFd(node.arguments[0]) === 1
    if (ts.isPropertyAccessExpression(callee) && callee.name.text === 'write'
      && (isProcessStream(callee.expression, 'stdout') || isProcessStream(callee.expression, 'stderr'))) return true
    return ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression)
      && callee.expression.text === 'console'
      && ['log', 'info', 'warn', 'error', 'debug'].includes(callee.name.text)
  }

  const finish = (() => {
    let found: ts.FunctionDeclaration | undefined
    const walk = (node: ts.Node): void => {
      if (found !== undefined) return
      if (ts.isFunctionDeclaration(node) && node.name?.text === 'finish') { found = node; return }
      ts.forEachChild(node, walk)
    }
    walk(file)
    return found
  })()
  const finishFound = finish !== undefined

  const propertyName = (name: ts.PropertyName): string => {
    if (ts.isIdentifier(name)) return name.text
    if (ts.isStringLiteral(name)) return name.text
    if (ts.isComputedPropertyName(name) && ts.isStringLiteral(name.expression)) return name.expression.text
    return ''
  }

  const callbacks: ts.Node[] = []
  let helperFound = false
  const collectCallbacks = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression
      if (ts.isIdentifier(callee) && callee.text === 'exitProbe') {
        helperFound = true
        const arg = node.arguments[0]
        if (arg !== undefined && ts.isObjectLiteralExpression(arg)) {
          for (const prop of arg.properties) {
            if (!ts.isPropertyAssignment(prop) || propertyName(prop.name) !== 'writeStdout') continue
            const init = prop.initializer
            if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) callbacks.push(init)
            else if (ts.isIdentifier(init)) {
              const resolved = functions.get(init.text)
              if (resolved !== undefined) callbacks.push(resolved)
            }
          }
        }
      }
    }
    ts.forEachChild(node, collectCallbacks)
  }
  if (finish?.body !== undefined) collectCallbacks(finish.body)

  const insideCallback = (node: ts.Node): boolean => callbacks.some((callback) => {
    const start = callback.getStart(file)
    const end = callback.getEnd()
    return node.getStart(file) >= start && node.getEnd() <= end
  })

  const stray = new Set<number>()
  const legit = new Set<number>()

  /**
   * `applyInline` is false when we descend into a resolved function body: the
   * call path, not the body's own range, decides whether the write is inside
   * the writeStdout callback. Otherwise a callback also called outside would
   * be misclassified as legit on the outside path.
   */
  const analyze = (node: ts.Node, inCallback: boolean, depth: number, path: ReadonlySet<ts.Node>, applyInline: boolean): void => {
    const here = inCallback || (applyInline && insideCallback(node))
    if (ts.isCallExpression(node) && isStdioWrite(node)) {
      const at = node.getStart(file)
      if (here) legit.add(at)
      else stray.add(at)
    }
    if (ts.isCallExpression(node) && depth < 2 && ts.isIdentifier(node.expression)) {
      const target = functions.get(node.expression.text)
      if (target !== undefined && target.body !== undefined && !path.has(target)) {
        const next = new Set(path)
        next.add(target)
        analyze(target.body, here, depth + 1, next, false)
      }
    }
    ts.forEachChild(node, (child) => analyze(child, here, depth, path, applyInline))
  }
  if (finish?.body !== undefined) analyze(finish.body, false, 0, new Set(), true)
  for (const callback of callbacks) {
    const body = (callback as ts.FunctionLikeDeclaration).body
    if (body !== undefined) analyze(body, true, 0, new Set(), false)
  }
  for (const position of stray) legit.delete(position)

  return {
    finishFound,
    helperFound,
    strayWrites: [...stray].sort((left, right) => left - right),
    legitWrites: [...legit].sort((left, right) => left - right),
  }
}

const hasTextAt = (source: string, positions: readonly number[], text: string): boolean =>
  positions.some((position) => source.startsWith(text, position))

describe('probe exit chain survives a dead pipe', () => {
  it('still destroys the window and exits when writing stdout throws EPIPE', () => {
    const calls: string[] = []
    const result = exitProbe({
      writeStdout: () => { calls.push('write'); throw Object.assign(new Error('broken pipe'), { code: 'EPIPE' }) },
      destroy: () => { calls.push('destroy') },
      exit: () => { calls.push('exit') },
    })
    expect(calls).toEqual(['write', 'destroy', 'exit'])
    expect(result.failures).toEqual(['stdout: EPIPE'])
  })

  it('exits even when the result-file write throws as well', () => {
    const calls: string[] = []
    const result = exitProbe({
      writeStdout: () => { throw Object.assign(new Error('broken pipe'), { code: 'EPIPE' }) },
      writeFiles: () => { throw Object.assign(new Error('read only'), { code: 'EROFS' }) },
      destroy: () => { calls.push('destroy') },
      exit: () => { calls.push('exit') },
    })
    expect(calls).toEqual(['destroy', 'exit'])
    expect(result.failures).toEqual(['stdout: EPIPE', 'files: EROFS'])
  })

  it('exits when destroy itself throws', () => {
    const calls: string[] = []
    exitProbe({
      writeStdout: () => { calls.push('write') },
      destroy: () => { throw new Error('window already gone') },
      exit: () => { calls.push('exit') },
    })
    expect(calls).toEqual(['write', 'exit'])
  })

  it('passes the exit code through', () => {
    const codes: number[] = []
    exitProbe({ exit: (code) => { codes.push(code) }, code: 1 })
    expect(codes).toEqual([1])
  })

  it('reports no failures on the happy path', () => {
    const result = exitProbe({
      writeStdout: () => {},
      writeFiles: () => {},
      destroy: () => {},
      exit: () => {},
    })
    expect(result.failures).toEqual([])
  })
})

describe('every window probe routes its exit through probe-exit', () => {
  for (const path of PROBES) {
    it(`${path} imports exitProbe`, () => {
      const text = readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8')
      expect(text, `${path} must import exitProbe from ./probe-exit.mjs`)
        .toMatch(/import\s*\{[^}]*exitProbe[^}]*\}\s*from\s*['"]\.\/probe-exit\.mjs['"]/u)
    })

    it(`${path} routes every stdio write inside finish() through the writeStdout callback`, () => {
      const text = readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8')
      const result = fd1WritesInsideWriteStdout(text)
      expect(result.finishFound, `${path} must still have finish()`).toBe(true)
      expect(result.helperFound, `${path} finish() must call exitProbe`).toBe(true)
      expect(result.strayWrites, `${path} must not write fd 1 outside the writeStdout callback`).toEqual([])
    })
  }
})

type Fixture = Readonly<{
  readonly name: string
  readonly source: string
  readonly accept: boolean
  readonly strayText?: string
  readonly legitText?: string
}>

const wrap = (body: string): string => `function finish(error) {\n${body}\n}\n`
const helper = `
const exited = exitProbe({
  writeStdout: () => { writeFileSync(1, 'callback') },
  destroy: () => {},
  exit: (code) => { app.exit(code) },
})`

const fixtures: readonly Fixture[] = [
  { name: 'normal callback', source: wrap(helper), accept: true, legitText: "writeFileSync(1, 'callback')" },
  {
    name: 'bare write before the helper pins membership',
    source: wrap(`writeFileSync(1, 'bare')\n${helper}`),
    accept: false,
    strayText: "writeFileSync(1, 'bare')",
    legitText: "writeFileSync(1, 'callback')",
  },
  {
    name: 'write only in a module-level unrelated function',
    source: `function unrelated(result) { writeFileSync(1, 'unrelated') }
function finish(error) {
  unrelated(result)
  ${helper}
}
`,
    accept: false,
    strayText: "writeFileSync(1, 'unrelated')",
    legitText: "writeFileSync(1, 'callback')",
  },
  {
    name: 'write inside the destroy callback',
    source: wrap(`
const exited = exitProbe({
  writeStdout: () => { writeFileSync(1, 'callback') },
  destroy: () => { writeFileSync(1, 'destroy') },
  exit: (code) => { app.exit(code) },
})`),
    accept: false,
    strayText: "writeFileSync(1, 'destroy')",
    legitText: "writeFileSync(1, 'callback')",
  },
  {
    name: 'two-hop module-level helper',
    source: `function inner(result) { writeFileSync(1, 'inner') }
function outer(result) { inner(result) }
function finish(error) {
  outer(result)
  ${helper}
}
`,
    accept: false,
    strayText: "writeFileSync(1, 'inner')",
  },
  { name: 'fs namespace call', source: `import fs from 'node:fs'\n${wrap(`fs.writeFileSync(1, 'namespace')\n${helper}`)}`, accept: false, strayText: "fs.writeFileSync(1, 'namespace')" },
  { name: 'fs bracket call', source: `import fs from 'node:fs'\n${wrap(`fs['writeFileSync'](1, 'bracket')\n${helper}`)}`, accept: false, strayText: "fs['writeFileSync'](1, 'bracket')" },
  { name: 'import writeFileSync alias', source: `import { writeFileSync as writeAll } from 'node:fs'\n${wrap(`writeAll(1, 'alias')\n${helper}`)}`, accept: false, strayText: "writeAll(1, 'alias')" },
  { name: 'process.stdout.write', source: wrap(`process.stdout.write('out')\n${helper}`), accept: false, strayText: "process.stdout.write('out')" },
  { name: 'process.stderr.write', source: wrap(`process.stderr.write('err')\n${helper}`), accept: false, strayText: "process.stderr.write('err')" },
  { name: 'non-literal fd constant 1', source: wrap(`const FD = 1\nwriteFileSync(FD, 'fd')\n${helper}`), accept: false, strayText: "writeFileSync(FD, 'fd')" },
  { name: 'hex fd 0x1', source: wrap(`writeFileSync(0x1, 'hex')\n${helper}`), accept: false, strayText: "writeFileSync(0x1, 'hex')" },
  { name: 'console.log', source: wrap(`console.log('log')\n${helper}`), accept: false, strayText: "console.log('log')" },
  {
    name: 'writeStdout by module-level function identifier',
    source: `function writeResult() { writeFileSync(1, 'identifier') }
function finish(error) {
  exitProbe({ writeStdout: writeResult, destroy: () => {}, exit: (code) => app.exit(code) })
}
`,
    accept: true,
    legitText: "writeFileSync(1, 'identifier')",
  },
  {
    name: 'helper called only from inside writeStdout',
    source: `function writeResult() { writeFileSync(1, 'called-inside') }
function finish(error) {
  exitProbe({ writeStdout: () => writeResult(), destroy: () => {}, exit: (code) => app.exit(code) })
}
`,
    accept: true,
    legitText: "writeFileSync(1, 'called-inside')",
  },
]

describe('the scope judgement itself (fixtures)', () => {
  for (const fixture of fixtures) {
    it(`${fixture.accept ? 'accepts' : 'rejects'}: ${fixture.name}`, () => {
      const result = fd1WritesInsideWriteStdout(fixture.source)
      expect(result.finishFound, fixture.name).toBe(true)
      expect(result.helperFound, fixture.name).toBe(true)
      if (fixture.accept) {
        expect(result.strayWrites, `${fixture.name} must be accepted`).toEqual([])
        if (fixture.legitText !== undefined) {
          expect(hasTextAt(fixture.source, result.legitWrites, fixture.legitText), `${fixture.name} must route the write`).toBe(true)
        }
      } else {
        expect(result.strayWrites.length, `${fixture.name} must be rejected`).toBeGreaterThan(0)
        if (fixture.strayText !== undefined) {
          expect(hasTextAt(fixture.source, result.strayWrites, fixture.strayText), `${fixture.name} must name the stray write`).toBe(true)
        }
        if (fixture.legitText !== undefined) {
          expect(hasTextAt(fixture.source, result.legitWrites, fixture.legitText), `${fixture.name} must keep the callback write legit`).toBe(true)
        }
      }
    })
  }
})

describe('guardProbeStdio keeps the probe alive on a dead stdio pipe', () => {
  it('reports both stream names and the allowed code', () => {
    const seen: string[] = []
    const unguard = guardProbeStdio({ onError: (stream, code) => { seen.push(`${stream}:${code}`) } })
    try {
      process.stdout.emit('error', Object.assign(new Error('broken pipe'), { code: 'EPIPE' }))
      process.stderr.emit('error', Object.assign(new Error('broken pipe'), { code: 'EPIPE' }))
      expect(seen).toEqual(['stdout:EPIPE', 'stderr:EPIPE'])
    } finally { unguard() }
  })

  it('does not throw when the reporter itself throws, on either stream', () => {
    const unguard = guardProbeStdio({ onError: () => { throw new Error('reporter blew up') } })
    try {
      const error = Object.assign(new Error('x'), { code: 'EPIPE' })
      expect(() => process.stdout.emit('error', error)).not.toThrow()
      expect(() => process.stderr.emit('error', error)).not.toThrow()
    } finally { unguard() }
  })

  it('removes both listeners and leaves no recording residue', () => {
    const before = {
      stdout: process.stdout.listenerCount('error'),
      stderr: process.stderr.listenerCount('error'),
    }
    const seen: string[] = []
    const unguard = guardProbeStdio({ onError: (stream) => { seen.push(stream) } })
    expect(process.stdout.listenerCount('error')).toBe(before.stdout + 1)
    expect(process.stderr.listenerCount('error')).toBe(before.stderr + 1)
    unguard()
    expect(process.stdout.listenerCount('error')).toBe(before.stdout)
    expect(process.stderr.listenerCount('error')).toBe(before.stderr)
    expect(seen).toEqual([])
    const emitsThrow = (stream: NodeJS.WriteStream): boolean => {
      try { stream.emit('error', Object.assign(new Error('x'), { code: 'EPIPE' })); return false }
      catch { return true }
    }
    if (before.stdout === 0) expect(emitsThrow(process.stdout), 'stdout must be listener-free').toBe(true)
    if (before.stderr === 0) expect(emitsThrow(process.stderr), 'stderr must be listener-free').toBe(true)
  })
})

function hasTopLevelGuardProbeStdioCall(source: string): boolean {
  const file = ts.createSourceFile('probe.mjs', source, ts.ScriptTarget.ESNext, true, ts.ScriptKind.JS)
  let imported = false
  let topLevelCalled = false
  const walkModuleScope = (node: ts.Node): void => {
    if (ts.isFunctionLike(node) && !ts.isSourceFile(node)) return
    if (
      ts.isImportDeclaration(node)
      && ts.isStringLiteral(node.moduleSpecifier)
      && node.moduleSpecifier.text === './probe-exit.mjs'
      && node.importClause?.namedBindings !== undefined
      && ts.isNamedImports(node.importClause.namedBindings)
      && node.importClause.namedBindings.elements.some((el) => el.name.text === 'guardProbeStdio')
    ) {
      imported = true
    }
    if (
      ts.isCallExpression(node)
      && ts.isIdentifier(node.expression)
      && node.expression.text === 'guardProbeStdio'
    ) {
      topLevelCalled = true
    }
    ts.forEachChild(node, walkModuleScope)
  }
  walkModuleScope(file)
  return imported && topLevelCalled
}

describe('every probe that owns a host stdout pipe actually calls guardProbeStdio', () => {
  for (const path of GUARDED_PROBES) {
    it(`${path} calls guardProbeStdio() at module top level`, () => {
      const text = readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8')
      expect(hasTopLevelGuardProbeStdioCall(text), `${path} must import and call guardProbeStdio() at top level`).toBe(true)
    })
  }

  it('rejects a probe that only mentions guardProbeStdio() inside a block comment or dead function', () => {
    const commentTrick = `import { guardProbeStdio } from './probe-exit.mjs'\n/*\n  guardProbeStdio()\n*/\n`
    const deadFunctionTrick = `import { guardProbeStdio } from './probe-exit.mjs'\nfunction neverCalled() {\n  guardProbeStdio()\n}\n`
    const validTopLevel = `import { guardProbeStdio } from './probe-exit.mjs'\nguardProbeStdio()\n`
    expect(hasTopLevelGuardProbeStdioCall(commentTrick)).toBe(false)
    expect(hasTopLevelGuardProbeStdioCall(deadFunctionTrick)).toBe(false)
    expect(hasTopLevelGuardProbeStdioCall(validTopLevel)).toBe(true)
  })

  it('the experts probe does not carry a dead guardProbeStdio import', () => {
    const text = readFileSync(fileURLToPath(new URL('../test/support/desktop-experts-window-probe.mjs', import.meta.url)), 'utf8')
    expect(text).not.toMatch(/guardProbeStdio/u)
  })

  it('every window probe runner tags the root Electron argv with --sage-probe-root so orphanLines sees the root process', () => {
    for (const spec of [
      'test/desktop-send.spec.ts',
      'test/desktop-first-run.spec.ts',
      'test/session-control-real.spec.ts',
      'test/all-pages-sweep.spec.ts',
      'test/excel-diff-real.spec.ts',
    ]) {
      const text = readFileSync(fileURLToPath(new URL(`../${spec}`, import.meta.url)), 'utf8')
      expect(text, `${spec} must tag the spawned probe argv with --sage-probe-root`).toContain('`--sage-probe-root=${root}`')
    }
  })
})

const GATE_ELECTRON_SEGMENT_CAP_MS = 1_200_000

interface ProbeTimeoutBudgetInput {
  readonly label: string
  readonly stepSumMs: number
  readonly watchdogMs: number
  readonly forceExitMs: number
  readonly materializeMs: number
  readonly killerMs: number
  readonly testTimeoutMs: number
}

function checkProbeTimeoutHierarchy(input: ProbeTimeoutBudgetInput): string[] {
  const violations: string[] = []
  if (!(input.stepSumMs < input.watchdogMs)) {
    violations.push(`${input.label}: stepSumMs (${String(input.stepSumMs)}) must be < watchdogMs (${String(input.watchdogMs)})`)
  }
  if (!(input.watchdogMs + input.forceExitMs < input.killerMs)) {
    violations.push(`${input.label}: watchdogMs + forceExitMs (${String(input.watchdogMs + input.forceExitMs)}) must be < killerMs (${String(input.killerMs)})`)
  }
  if (!(input.materializeMs + input.killerMs < input.testTimeoutMs)) {
    violations.push(`${input.label}: materializeMs + killerMs (${String(input.materializeMs + input.killerMs)}) must be < testTimeoutMs (${String(input.testTimeoutMs)})`)
  }
  if (!(input.testTimeoutMs < GATE_ELECTRON_SEGMENT_CAP_MS)) {
    violations.push(`${input.label}: testTimeoutMs (${String(input.testTimeoutMs)}) must be < gate segment cap (${String(GATE_ELECTRON_SEGMENT_CAP_MS)})`)
  }
  return violations
}

function parseTopLevelNumericConsts(source: string): Map<string, number> {
  const kind = ts.ScriptKind.TS
  const file = ts.createSourceFile('probe-budget.ts', source, ts.ScriptTarget.ESNext, true, kind)
  const out = new Map<string, number>()
  for (const statement of file.statements) {
    if (!ts.isVariableStatement(statement)) continue
    const isConst = (statement.declarationList.flags & ts.NodeFlags.Const) !== 0
    if (!isConst) continue
    for (const decl of statement.declarationList.declarations) {
      if (ts.isIdentifier(decl.name) && decl.initializer !== undefined && ts.isNumericLiteral(decl.initializer)) {
        out.set(decl.name.text, Number(decl.initializer.text.replaceAll('_', '')))
      }
    }
  }
  return out
}

function findInlineLargeNumericLiteralsInFunctions(source: string): number[] {
  const file = ts.createSourceFile('probe.mjs', source, ts.ScriptTarget.ESNext, true, ts.ScriptKind.JS)
  const hits: number[] = []
  const walk = (node: ts.Node, depth: number): void => {
    const nextDepth = ts.isFunctionLike(node) && !ts.isSourceFile(node) ? depth + 1 : depth
    if (nextDepth > 0 && ts.isNumericLiteral(node)) {
      const value = Number(node.text.replaceAll('_', ''))
      if (value > 1_024) hits.push(value)
    }
    ts.forEachChild(node, (child) => { walk(child, nextDepth) })
  }
  walk(file, 0)
  return hits
}

function mustConst(map: Map<string, number>, fileLabel: string, key: string): number {
  const value = map.get(key)
  expect(value, `${fileLabel} missing top-level numeric const ${key}`).toBeDefined()
  expect(Number.isFinite(value) && (value ?? 0) > 0, `${fileLabel} const ${key} must be positive`).toBe(true)
  return value!
}

describe('electron probe timeout hierarchy (P-97)', () => {
  const readRel = (relPath: string): string =>
    readFileSync(fileURLToPath(new URL(`../${relPath}`, import.meta.url)), 'utf8')

  const surfaceContract = JSON.parse(
    readFileSync(new URL('../../../docs/specs/2026-12-12-stitch-27-surface-contract.json', import.meta.url), 'utf8'),
  ) as { readonly sweepPages: readonly string[] }

  interface MaterializeProbeGuardEntry {
    readonly label: string
    readonly specPath: string
    readonly probePath: string
    readonly stepSumOf: (probeConsts: Map<string, number>, probeFileLabel: string) => number
    readonly extraCheck?: (probeConsts: Map<string, number>, probeFileLabel: string) => void
  }

  const P97_MATERIALIZE_PROBES: readonly MaterializeProbeGuardEntry[] = [
    {
      label: 'zero-telemetry-cold-start',
      specPath: 'test/zero-telemetry-cold-start.spec.ts',
      probePath: 'test/support/zero-telemetry-cold-start-probe.mjs',
      stepSumOf: (probe, file) =>
        mustConst(probe, file, 'WAIT_WINDOW_MS')
        + mustConst(probe, file, 'WAIT_LOAD_MS')
        + 2 * mustConst(probe, file, 'HIDDEN_LOAD_MS')
        + mustConst(probe, file, 'DEFAULT_IDLE_MS')
        + mustConst(probe, file, 'PROBE_OVERHEAD_MS'),
    },
    {
      label: 'session-control-real',
      specPath: 'test/session-control-real.spec.ts',
      probePath: 'test/support/session-control-real-probe.mjs',
      stepSumOf: (probe, file) =>
        mustConst(probe, file, 'WAIT_WINDOW_MS')
        + mustConst(probe, file, 'WAIT_LOAD_MS')
        + mustConst(probe, file, 'POLL_PAUSED_MS')
        + mustConst(probe, file, 'ROUTE_STEPS_BUDGET_MS'),
    },
    {
      label: 'desktop-send',
      specPath: 'test/desktop-send.spec.ts',
      probePath: 'test/support/desktop-send-probe.mjs',
      stepSumOf: (probe, file) =>
        mustConst(probe, file, 'WAIT_WINDOW_MS')
        + 2 * mustConst(probe, file, 'COMPOSER_MOUNT_MS')
        + mustConst(probe, file, 'ONBOARDING_SETTLE_MS')
        + mustConst(probe, file, 'ADOPT_PICK_WAIT_MS')
        + mustConst(probe, file, 'ADOPT_CONFIRM_WAIT_MS')
        + mustConst(probe, file, 'ADOPT_SETTLE_MS')
        + mustConst(probe, file, 'ROSTER_WAIT_MS')
        + mustConst(probe, file, 'SELECT_MATTER_WAIT_MS')
        + 3 * mustConst(probe, file, 'WIZARD_STEP_WAIT_MS')
        + mustConst(probe, file, 'CONFIRM_CARD_WAIT_MS')
        + mustConst(probe, file, 'CREATE_ACTIVE_WAIT_MS')
        + mustConst(probe, file, 'RETURN_COMPOSER_WAIT_MS')
        + mustConst(probe, file, 'SEND_CAPTURE_WAIT_MS')
        + mustConst(probe, file, 'TURN_SETTLE_MS')
        + mustConst(probe, file, 'MICRO_DELAYS_AND_ROUTES_BUDGET_MS'),
    },
    {
      label: 'desktop-first-run',
      specPath: 'test/desktop-first-run.spec.ts',
      probePath: 'test/support/desktop-first-run-probe.mjs',
      stepSumOf: (probe, file) =>
        mustConst(probe, file, 'WAIT_WINDOW_MS')
        + 2 * mustConst(probe, file, 'COMPOSER_MOUNT_MS')
        + mustConst(probe, file, 'ONBOARDING_SETTLE_MS')
        + 3 * mustConst(probe, file, 'ADOPT_UI_WAIT_MS')
        + 3 * mustConst(probe, file, 'ADOPT_ROUTE_WAIT_MS')
        + mustConst(probe, file, 'SHELL_READY_WAIT_MS')
        + mustConst(probe, file, 'ROSTER_ENTRY_WAIT_MS')
        + 8 * mustConst(probe, file, 'WIZARD_STEP_WAIT_MS')
        + mustConst(probe, file, 'CONFIRM_CARD_WAIT_MS')
        + mustConst(probe, file, 'DRAFT_CONVERT_WAIT_MS')
        + 3 * mustConst(probe, file, 'AUTOBIND_STEP_WAIT_MS')
        + mustConst(probe, file, 'MAX_SEND_DELAY_MS')
        + mustConst(probe, file, 'ENTER_SESSION_WAIT_MS')
        + mustConst(probe, file, 'TASK_INPUT_WAIT_MS')
        + mustConst(probe, file, 'SEND_REQUEST_WAIT_MS')
        + mustConst(probe, file, 'MICRO_DELAYS_AND_ROUTES_BUDGET_MS'),
    },
    {
      label: 'all-pages-sweep',
      specPath: 'test/all-pages-sweep.spec.ts',
      probePath: 'test/support/all-pages-sweep-probe.mjs',
      stepSumOf: (probe, file) => {
        const pageCount = mustConst(probe, file, 'SWEEP_PAGE_COUNT')
        return mustConst(probe, file, 'WAIT_WINDOW_MS')
          + mustConst(probe, file, 'WAIT_LOAD_MS')
          + mustConst(probe, file, 'SHELL_MOUNT_WAIT_MS')
          + mustConst(probe, file, 'BOOT_ROUTES_WAIT_MS')
          + mustConst(probe, file, 'OPEN_ACCOUNT_MENU_MS')
          + mustConst(probe, file, 'ACCOUNT_MENU_POLL_MS')
          + pageCount * (mustConst(probe, file, 'PAGE_CLICK_TIMEOUT_MS') + mustConst(probe, file, 'PAGE_SETTLE_MS'))
          + mustConst(probe, file, 'PROBE_OVERHEAD_MS')
      },
      extraCheck: (probe, file) => {
        expect(mustConst(probe, file, 'SWEEP_PAGE_COUNT')).toBe(surfaceContract.sweepPages.length)
      },
    },
    {
      label: 'excel-diff-real',
      specPath: 'test/excel-diff-real.spec.ts',
      probePath: 'test/support/excel-diff-real-probe.mjs',
      stepSumOf: (probe, file) =>
        mustConst(probe, file, 'MAIN_LOAD_MS')
        + mustConst(probe, file, 'ROUTE_TIMEOUT_MS')
        + mustConst(probe, file, 'WAIT_ISOLATED_MS')
        + mustConst(probe, file, 'ISOLATED_DOC_LOAD_MS')
        + mustConst(probe, file, 'WAIT_READY_MS')
        + mustConst(probe, file, 'WAIT_WRITTEN_MS')
        + mustConst(probe, file, 'CAPTURE_AND_EVAL_OVERHEAD_MS'),
      extraCheck: (probe, file) => {
        expect(mustConst(probe, file, 'ISOLATED_CANDIDATE_LOAD_MS')).toBeLessThan(mustConst(probe, file, 'WAIT_ISOLATED_MS'))
        expect(mustConst(probe, file, 'PANEL_QUERY_TIMEOUT_MS')).toBeLessThan(mustConst(probe, file, 'WAIT_WRITTEN_MS'))
      },
    },
  ]

  it('all 6/6 materialize Electron probes satisfy strict monotonic timeout budgets over all sequential steps', () => {
    for (const entry of P97_MATERIALIZE_PROBES) {
      const probeFileLabel = entry.probePath.split('/').pop()!
      const specFileLabel = entry.specPath.split('/').pop()!
      const probeSrc = readRel(entry.probePath)
      const specSrc = readRel(entry.specPath)
      const probeConsts = parseTopLevelNumericConsts(probeSrc)
      const specConsts = parseTopLevelNumericConsts(specSrc)
      expect(findInlineLargeNumericLiteralsInFunctions(probeSrc), `${probeFileLabel} inline numeric literals > 1024`).toEqual([])
      entry.extraCheck?.(probeConsts, probeFileLabel)
      expect(checkProbeTimeoutHierarchy({
        label: entry.label,
        stepSumMs: entry.stepSumOf(probeConsts, probeFileLabel),
        watchdogMs: mustConst(probeConsts, probeFileLabel, 'BASE_WATCHDOG_MS'),
        forceExitMs: mustConst(probeConsts, probeFileLabel, 'FORCE_EXIT_MS'),
        materializeMs: mustConst(specConsts, specFileLabel, 'MATERIALIZE_TIMEOUT_MS'),
        killerMs: mustConst(specConsts, specFileLabel, 'KILLER_TIMEOUT_MS'),
        testTimeoutMs: mustConst(specConsts, specFileLabel, 'TEST_TIMEOUT_MS'),
      }), `${entry.label} budget hierarchy`).toEqual([])
    }
  })

  it('covers every ELECTRON_SPECS entry that defines function materialize( (6/6 completeness lock)', () => {
    const materializeSpecs = ELECTRON_SPECS.filter((specPath) => readRel(specPath).includes('function materialize('))
    expect(materializeSpecs.length).toBeGreaterThanOrEqual(6)
    const guardedSpecs = P97_MATERIALIZE_PROBES.map((entry) => entry.specPath)
    expect([...guardedSpecs].sort()).toEqual([...materializeSpecs].sort())
  })

  it('rejects inverted step-sum/watchdog, killer, testTimeout or inline untracked multi-second waits', () => {
    expect(checkProbeTimeoutHierarchy({
      label: 'inverted-watchdog',
      stepSumMs: 312_000,
      watchdogMs: 190_000,
      forceExitMs: 10_000,
      materializeMs: 120_000,
      killerMs: 215_000,
      testTimeoutMs: 260_000,
    })).toHaveLength(2)
    expect(findInlineLargeNumericLiteralsInFunctions('async function run() { await delay(5_000) }')).toEqual([5000])
  })
})
