/**
 * `gate-zero-telemetry.mjs` 的正反双向自测（SAGE-W5-04 / P-02）。
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  ZERO_TELEMETRY_OBSERVATION_PROBE,
  ZERO_TELEMETRY_OBSERVATION_SCHEMA,
  checkObservedLifecycleRequests,
  checkZeroTelemetry,
  collectTelemetryScanFiles,
  readZeroTelemetryObservation,
} from './gate-zero-telemetry.mjs'

const repoRoot = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: join(dirname(fileURLToPath(import.meta.url)), '..', '..'), encoding: 'utf8' }).trim()
const baselineFiles = collectTelemetryScanFiles(repoRoot)
const LOCAL_OBSERVATION = ['http://127.0.0.1:12345/__zero_telemetry_marker__']

function writeObservation(payload) {
  const dir = mkdtempSync(join(tmpdir(), 'sage-zero-telemetry-'))
  const file = join(dir, 'observation.json')
  writeFileSync(file, typeof payload === 'string' ? payload : JSON.stringify(payload), 'utf8')
  return { dir, file }
}

function validObservation(overrides = {}) {
  return {
    schemaVersion: ZERO_TELEMETRY_OBSERVATION_SCHEMA,
    kind: 'zero-telemetry-cold-start',
    probe: ZERO_TELEMETRY_OBSERVATION_PROBE,
    completed: true,
    observerReachable: true,
    idleMs: 30000,
    observedRequests: LOCAL_OBSERVATION,
    ...overrides,
  }
}

test('基线：当前源码与构建产物不含遥测域名或 SDK 引用（必须带非空冷启动观察）', () => {
  assert.ok(baselineFiles.length >= 20, `expected a real scan scope, got ${String(baselineFiles.length)}`)
  const result = checkZeroTelemetry({ files: baselineFiles, observedRequests: LOCAL_OBSERVATION })
  assert.equal(result.passed, true, JSON.stringify(result.violations, null, 2))
  assert.match(result.note, /observed 1 outbound requests/u)
})

test('空射程必判红（P-02）', () => {
  const result = checkZeroTelemetry({ files: [], observedRequests: LOCAL_OBSERVATION })
  assert.equal(result.passed, false)
  assert.match(result.violations[0], /空射程必须判红/u)
})

test('缺少运行时观察或观察为空必判红（P-02）', () => {
  const missing = checkZeroTelemetry({ files: baselineFiles })
  assert.equal(missing.passed, false)
  assert.match(missing.violations.join('\n'), /缺少冷启动运行时观察/u)
  const empty = checkZeroTelemetry({ files: baselineFiles, observedRequests: [] })
  assert.equal(empty.passed, false)
  assert.match(empty.violations.join('\n'), /空观察必须判红/u)
})

test('源码中出现分析域名或遥测 SDK 引用必判红', () => {
  const host = checkZeroTelemetry({ files: [{ path: 'apps/sage-shell/src/x.ts', text: 'fetch("https://www.google-analytics.com/collect")' }], observedRequests: LOCAL_OBSERVATION })
  assert.equal(host.passed, false)
  assert.ok(host.violations[0].includes('google-analytics.com'))
  const sdk = checkZeroTelemetry({ files: [{ path: 'apps/sage-shell/src/y.ts', text: 'import * as Sentry from "@sentry/electron";' }], observedRequests: LOCAL_OBSERVATION })
  assert.equal(sdk.passed, false)
  assert.ok(sdk.violations[0].includes('SDK'))
})

test('冷启动观察：分析域名必判红，干净列表通过，空列表与非法输入判红', () => {
  const dirty = checkObservedLifecycleRequests(['https://api.deepseek.com/v1', 'https://www.google-analytics.com/x'])
  assert.equal(dirty.passed, false)
  assert.ok(dirty.violations[0].includes('google-analytics.com'))
  const clean = checkObservedLifecycleRequests(['https://api.deepseek.com/v1'])
  assert.equal(clean.passed, true)
  const empty = checkObservedLifecycleRequests([])
  assert.equal(empty.passed, false)
  assert.match(empty.violations[0], /空观察必须判红/u)
  const bad = checkObservedLifecycleRequests('not-an-array')
  assert.equal(bad.passed, false)
})

test('观察文件读取：缺失/畸形/未完成/静置不足/空观察必判红，合法文件通过但含遥测域名必判红', () => {
  const missingFile = join(tmpdir(), `sage-missing-observation-${String(Date.now())}.json`)
  assert.deepEqual(readZeroTelemetryObservation(missingFile), { state: 'missing' })
  assert.equal(checkZeroTelemetry({ files: baselineFiles, observationPath: missingFile }).passed, false)

  const invalidCases = [
    '{broken',
    validObservation({ schemaVersion: 'wrong' }),
    validObservation({ probe: 'other-probe' }),
    validObservation({ completed: false }),
    validObservation({ observerReachable: false }),
    validObservation({ idleMs: 29_999 }),
    validObservation({ observedRequests: [] }),
    validObservation({ observedRequests: [''] }),
  ]
  for (const payload of invalidCases) {
    const { dir, file } = writeObservation(payload)
    try {
      const loaded = readZeroTelemetryObservation(file)
      assert.equal(loaded.state, 'invalid')
      const result = checkZeroTelemetry({ files: baselineFiles, observationPath: file })
      assert.equal(result.passed, false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  const valid = writeObservation(validObservation())
  try {
    const loaded = readZeroTelemetryObservation(valid.file)
    assert.deepEqual(loaded, { state: 'read', observedRequests: LOCAL_OBSERVATION })
    const result = checkZeroTelemetry({ files: baselineFiles, observationPath: valid.file })
    assert.equal(result.passed, true, JSON.stringify(result.violations, null, 2))
  } finally {
    rmSync(valid.dir, { recursive: true, force: true })
  }

  const dirty = writeObservation(validObservation({ observedRequests: [...LOCAL_OBSERVATION, 'https://www.google-analytics.com/x'] }))
  try {
    const result = checkZeroTelemetry({ files: baselineFiles, observationPath: dirty.file })
    assert.equal(result.passed, false)
    assert.match(result.violations.join('\n'), /google-analytics\.com/u)
  } finally {
    rmSync(dirty.dir, { recursive: true, force: true })
  }
})
