/**
 * `gate-zero-telemetry.mjs` 的正反双向自测（SAGE-W5-04 / P-02）。
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { checkObservedLifecycleRequests, checkZeroTelemetry, collectTelemetryScanFiles } from './gate-zero-telemetry.mjs'

const repoRoot = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: join(dirname(fileURLToPath(import.meta.url)), '..', '..'), encoding: 'utf8' }).trim()
const baselineFiles = collectTelemetryScanFiles(repoRoot)

test('基线：当前源码与构建产物不含遥测域名或 SDK 引用', () => {
  assert.ok(baselineFiles.length >= 20, `expected a real scan scope, got ${String(baselineFiles.length)}`)
  const result = checkZeroTelemetry({ files: baselineFiles })
  assert.equal(result.passed, true, JSON.stringify(result.violations, null, 2))
})

test('空射程必判红（P-02）', () => {
  const result = checkZeroTelemetry({ files: [] })
  assert.equal(result.passed, false)
  assert.match(result.violations[0], /空射程必须判红/u)
})

test('源码中出现分析域名或遥测 SDK 引用必判红', () => {
  const host = checkZeroTelemetry({ files: [{ path: 'apps/sage-shell/src/x.ts', text: 'fetch("https://www.google-analytics.com/collect")' }] })
  assert.equal(host.passed, false)
  assert.ok(host.violations[0].includes('google-analytics.com'))
  const sdk = checkZeroTelemetry({ files: [{ path: 'apps/sage-shell/src/y.ts', text: 'import * as Sentry from "@sentry/electron";' }] })
  assert.equal(sdk.passed, false)
  assert.ok(sdk.violations[0].includes('SDK'))
})

test('冷启动观察：分析域名必判红，干净列表通过，非法输入判红', () => {
  const dirty = checkObservedLifecycleRequests(['https://api.deepseek.com/v1', 'https://www.posthog.com/e/'])
  assert.equal(dirty.passed, false)
  assert.ok(dirty.violations[0].includes('posthog.com'))
  const clean = checkObservedLifecycleRequests(['https://api.deepseek.com/v1'])
  assert.equal(clean.passed, true)
  const empty = checkObservedLifecycleRequests([])
  assert.equal(empty.passed, true)
  const bad = checkObservedLifecycleRequests('not-an-array')
  assert.equal(bad.passed, false)
})
