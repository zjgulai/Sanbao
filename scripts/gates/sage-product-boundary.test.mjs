import test from 'node:test'
import assert from 'node:assert/strict'
import { checkSageProductBoundary } from './sage-product-boundary.mjs'

const files = [
  { path: 'apps/sage-shell/src/product/contracts.ts', text: 'export const state = "/.sage/state"' },
  { path: 'apps/sage-shell/src/product/app/desktop/main.tsx', text: 'export const render = () => "Sage"' },
  { path: 'apps/sage-shell/src/host/index.ts', text: 'export const host = true' },
  { path: 'apps/sage-shell/src/profile/layout.ts', text: 'export const layout = true' },
]

function withFile(path, text) {
  return files.map((file) => file.path === path ? { ...file, text } : file)
}

test('passes the minimal self-owned Sage source boundary', () => {
  const result = checkSageProductBoundary({ files })
  assert.equal(result.passed, true)
  assert.deepEqual(result.violations, [])
})

test('rejects a missing required product file and retired source files', () => {
  const missing = checkSageProductBoundary({ files: files.filter((file) => !file.path.endsWith('/main.tsx')) })
  assert.equal(missing.passed, false)
  assert.match(missing.violations[0], /main\.tsx/u)

  const retiredStreams = checkSageProductBoundary({
    files: [...files, { path: 'apps/sage-shell/src/host/streams.ts', text: 'export const legacy = true' }],
  })
  assert.equal(retiredStreams.passed, false)
  assert.ok(retiredStreams.violations.some((violation) => violation.includes('retired')))

  // WT-02D.1: the retired P0-2 adapter surface must not re-enter through source drift.
  const retiredAdapter = checkSageProductBoundary({
    files: [...files, { path: 'apps/sage-shell/src/adapter/handler.ts', text: 'export const handler = true' }],
  })
  assert.equal(retiredAdapter.passed, false)
  assert.ok(retiredAdapter.violations.some((violation) => violation.includes('adapter/handler.ts') && violation.includes('retired')))
})

test('rejects every product-side escape hatch and keeps the service ban off the host process only', () => {
  for (const token of ['/api', '/plugins', '/.dsh/remote-stream', '/.sanbao/', '__DSH_TRANSPORT__', 'localStorage', 'ctx.get(', '@deepseek-ai/', '../host/']) {
    const result = checkSageProductBoundary({
      files: withFile('apps/sage-shell/src/product/app/desktop/main.tsx', 'const drift = ' + JSON.stringify(token)),
    })
    assert.equal(result.passed, false, token)
    assert.ok(result.violations.some((violation) => violation.includes(token)), token)
  }

  // ADR-0198: the Cordis host process may read a service — the consumption registry
  // (gate:sage-service-consumption) is what reds an unregistered or stale consumer.
  const hostRead = checkSageProductBoundary({
    files: withFile('apps/sage-shell/src/host/readonly-bridge.ts', "const settings = ctx.get('settingsController')"),
  })
  assert.equal(hostRead.passed, true, JSON.stringify(hostRead.violations))

  // Every other source tree keeps the lexical ban, so the ban cannot be walked out of.
  for (const path of ['apps/sage-shell/src/main/index.ts', 'apps/sage-shell/src/appservice/composition.ts', 'apps/sage-shell/src/profile/paths.ts']) {
    const result = checkSageProductBoundary({
      files: [...files, { path, text: "const drift = ctx.get('settingsController')" }],
    })
    assert.equal(result.passed, false, path)
    assert.ok(result.violations.some((violation) => violation.includes(path) && violation.includes('ctx.get')), path)
  }
})

test('rejects an upstream product token but ignores a comment that documents the guard', () => {
  const leaked = checkSageProductBoundary({
    files: withFile('apps/sage-shell/src/product/app/desktop/main.tsx', 'const drift = "@deepseek-ai/dsh-web-frontend"'),
  })
  assert.equal(leaked.passed, false)
  assert.ok(leaked.violations.some((violation) => violation.includes('dsh-web-frontend')))

  const documented = checkSageProductBoundary({
    files: withFile('apps/sage-shell/src/product/app/desktop/main.tsx', '// @deepseek-ai/dsh-web-frontend must never be served here'),
  })
  assert.equal(documented.passed, true)
})

test('B5-B6: rejects inline block-comment bypass and .tsx boundary violations', () => {
  const inlineBypass = checkSageProductBoundary({
    files: withFile('apps/sage-shell/src/product/app/desktop/main.tsx', '/* note */ import { h } from "../host/index.js"'),
  })
  assert.equal(inlineBypass.passed, false)
  assert.ok(inlineBypass.violations.some((v) => v.includes('../host/')))

  const tsxViolation = checkSageProductBoundary({
    files: [...files, { path: 'apps/sage-shell/src/product/app/desktop/bad.tsx', text: 'import { x } from "../../../main/index.js"' }],
  })
  assert.equal(tsxViolation.passed, false)
  assert.ok(tsxViolation.violations.some((v) => v.includes('bad.tsx')))
})

test('B5-B4: rejects duplicate exported type declarations across files (contract-single-home)', () => {
  const dup = checkSageProductBoundary({
    files: [
      ...files,
      { path: 'apps/sage-shell/src/product/a.ts', text: 'export interface SharedShape { id: string }' },
      { path: 'apps/sage-shell/src/main/b.ts', text: 'export type SharedShape = { id: string }' },
    ],
  })
  assert.equal(dup.passed, false)
  assert.ok(dup.violations.some((v) => v.includes('SharedShape')))
})

test('fails loud on an empty scan', () => {
  const result = checkSageProductBoundary({ files: [] })
  assert.equal(result.passed, false)
  assert.match(result.violations[0], /no readable source/u)
})

test('E2E-14: rejects un-gated hardcoded coming-soon copy outside comments', () => {
  const bad = checkSageProductBoundary({
    files: withFile('apps/sage-shell/src/product/app/desktop/main.tsx', 'export const label = "这项功能即将推出"'),
  })
  assert.equal(bad.passed, false)
  assert.ok(bad.violations.some((v) => v.includes('即将推出')))

  const commentOnly = checkSageProductBoundary({
    files: withFile('apps/sage-shell/src/product/app/desktop/main.tsx', '// 即将推出 must never appear in literals'),
  })
  assert.equal(commentOnly.passed, true)
})
