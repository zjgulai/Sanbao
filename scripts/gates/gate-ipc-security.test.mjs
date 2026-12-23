/**
 * `gate-ipc-security.mjs` 的异步写原语与防误报自测（SANBAO-38 / T-W0-04）。
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { checkIpcSecurity, collectIpcSecurityFiles } from './gate-ipc-security.mjs'

const repoRoot = execFileSync('git', ['rev-parse', '--show-toplevel'], {
  cwd: join(dirname(fileURLToPath(import.meta.url)), '..', '..'),
  encoding: 'utf8',
}).trim()

const GUARD_IMPORT = "import { assertSafePath } from './security/path-jail.js'\n"
const GUARD_CALL = "assertSafePath(request.body.path, { allowedRoots: [] });\n"

function fileWith(text) {
  return [{ path: 'apps/sage-shell/src/main/example.ts', text }]
}

test('基线：当前 IPC 边界源文件全部通过检查（非空射程）', () => {
  const files = collectIpcSecurityFiles(repoRoot)
  assert.ok(files.length > 0, 'IPC 边界扫描射程为空')
  const result = checkIpcSecurity({ files })
  assert.equal(result.passed, true, result.violations.join('\n'))
  assert.match(result.note, new RegExp(`扫描 ${String(files.length)} 个 IPC 边界源文件`, 'u'))
})

test('空射程必判红，不得真空绿', () => {
  const result = checkIpcSecurity({ files: [] })
  assert.equal(result.passed, false)
  assert.match(result.violations.join('\n'), /空射程不得判绿/u)
})

test('fs/promises 具名异步写/删原语未过 assertSafePath 必判红', () => {
  const primitives = ['writeFile', 'appendFile', 'unlink', 'rm', 'rename', 'copyFile', 'truncate', 'cp']
  for (const primitive of primitives) {
    const text = [
      `import { ${primitive} } from 'node:fs/promises'`,
      `async function h(request: ServiceRequest) { await ${primitive}(request.body.path, 'x') }`,
    ].join('\n')
    const result = checkIpcSecurity({ files: fileWith(text) })
    assert.equal(result.passed, false, primitive)
    assert.match(result.violations[0], /assertSafePath/u, primitive)
    assert.match(result.violations[0], /fs\/promises/u, primitive)

    const guarded = checkIpcSecurity({
      files: fileWith([GUARD_IMPORT, text, GUARD_CALL].join('\n')),
    })
    assert.equal(guarded.passed, true, `${primitive}: ${guarded.violations.join(' | ')}`)
  }
})

test('fs/promises 别名导入、命名空间导入与 fs.promises 形态均被识别', () => {
  const samples = [
    [
      "import { writeFile as saveFile } from 'node:fs/promises'",
      'async function h(request: ServiceRequest) { await saveFile(request.body.path, "x") }',
    ],
    [
      "import * as fsp from 'node:fs/promises'",
      'async function h(request: ServiceRequest) { await fsp.rm(request.body.path, { force: true }) }',
    ],
    [
      "import fsp from 'fs/promises'",
      'async function h(request: ServiceRequest) { await fsp.copyFile(request.body.path, request.body.dest) }',
    ],
    [
      "import { promises as fsPromises } from 'node:fs'",
      'async function h(request: ServiceRequest) { await fsPromises.unlink(request.body.path) }',
    ],
    [
      "import fs from 'node:fs'",
      'async function h(request: ServiceRequest) { await fs.promises.rename(request.body.path, request.body.dest) }',
    ],
  ]
  for (const lines of samples) {
    const result = checkIpcSecurity({ files: fileWith(lines.join('\n')) })
    assert.equal(result.passed, false, lines.join('\n'))
    assert.match(result.violations[0], /assertSafePath/u)
  }
})

test('非文件系统同名方法（.rename/.unlink）不误报', () => {
  const text = [
    'import { rename } from "./session-channel.js"',
    'function h(request: ServiceRequest) {',
    '  options.rename({ matterRef: request.body.matterRef })',
    '  matterLinks.unlink({ matterRef: request.body.matterRef })',
    '}',
  ].join('\n')
  const result = checkIpcSecurity({ files: fileWith(text) })
  assert.equal(result.passed, true, result.violations.join(' | '))
})

test('仅导入只读 fs/promises 原语或注释中的写调用不判红', () => {
  const readOnly = [
    "import { readFile, readdir, stat } from 'node:fs/promises'",
    'async function h(request: ServiceRequest) { return readFile(request.body.path, "utf8") }',
  ].join('\n')
  const result = checkIpcSecurity({ files: fileWith(readOnly) })
  assert.equal(result.passed, true, result.violations.join(' | '))

  const commented = [
    "// import { writeFile } from 'node:fs/promises'",
    '/* async function h(request: ServiceRequest) { await rmSync(request.body.path); await writeFile(request.body.path, "x") } */',
    'function h(request: ServiceRequest) { return request.body.path }',
  ].join('\n')
  const commentedResult = checkIpcSecurity({ files: fileWith(commented) })
  assert.equal(commentedResult.passed, true, commentedResult.violations.join(' | '))
})

test('同步写/删原语与异步原语计数均计入 note', () => {
  const text = [
    "import { writeFile } from 'node:fs/promises'",
    GUARD_IMPORT,
    'async function h(request: ServiceRequest) {',
    GUARD_CALL,
    '  rmSync(request.body.path)',
    '  await writeFile(request.body.path, "x")',
    '}',
  ].join('\n')
  const result = checkIpcSecurity({ files: fileWith(text) })
  assert.equal(result.passed, true, result.violations.join(' | '))
  assert.match(result.note, /2 处写\/删调用/u)
})
