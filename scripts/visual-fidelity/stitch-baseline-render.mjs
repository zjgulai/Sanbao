#!/usr/bin/env node
/**
 * T-09 133 屏全量基准渲染。
 *
 * 按 `docs/specs/stitch-27-viewport-manifest.json` 的每屏视口，用无头 Chrome 渲染
 * `assets/stitch-design-system/baseline/2.7/<screenId>.html`，输出 PNG 到 --out，
 * 校验产出的 PNG 宽高 == 该屏 viewport，写 summary JSON（每屏 sourceSha256 / sha256 / bytes / 尺寸）。
 *
 * 缓存只在同时满足以下条件时复用：
 * - 上次 summary 该屏 sourceSha256 与现源 HTML 原字节 sha256 一致；
 * - 现存 PNG 的 sha256 与上次 summary 记录一致，尺寸等于 viewport。
 * 旧记录没有 sourceSha256 时必须重渲。
 *
 * usage:
 *   node scripts/visual-fidelity/stitch-baseline-render.mjs \
 *     [--out tmp/stitch-baseline-27] [--summary <file>] [--workers 5] [--budget 8000] [--force]
 */
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { resolveSageBrowserExecutable } from '../lib/browser-executable.mjs'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const manifestPath = join(repoRoot, 'docs', 'specs', 'stitch-27-viewport-manifest.json')
const htmlRoot = join(repoRoot, 'assets', 'stitch-design-system', 'baseline', '2.7')
const chromeBin = resolveSageBrowserExecutable() ?? '/Applications/ego lite.app/Contents/MacOS/ego lite'
const SUMMARY_SCHEMA = 'sage.stitch-t09-baseline-render.v1'

function arg(name, fallback) {
  const i = process.argv.indexOf(name)
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback
}

function positiveIntegerArg(name, fallback) {
  const i = process.argv.indexOf(name)
  if (i < 0) return fallback
  const raw = process.argv[i + 1]
  if (raw === undefined || !/^[1-9]\d*$/.test(raw)) {
    throw new Error(`invalid ${name}: ${String(raw)} (expected positive integer)`)
  }
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`invalid ${name}: ${raw} (expected positive integer)`)
  }
  return value
}

function readPngSize(buf) {
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) return null
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
}

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex')
}

function readPreviousScreens(summaryPath) {
  if (!existsSync(summaryPath)) return new Map()
  try {
    const parsed = JSON.parse(readFileSync(summaryPath, 'utf8'))
    if (parsed?.schema !== SUMMARY_SCHEMA || !Array.isArray(parsed.screens)) return new Map()
    const map = new Map()
    for (const rec of parsed.screens) {
      if (typeof rec?.screenId === 'string') map.set(rec.screenId, rec)
    }
    return map
  } catch {
    return new Map()
  }
}

function runChrome(screenId, width, height, outPng, budget) {
  const htmlPath = join(htmlRoot, `${screenId}.html`)
  return new Promise((resolvePromise) => {
    const child = spawn(chromeBin, [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      `--window-size=${width},${height}`,
      `--virtual-time-budget=${budget}`,
      `--screenshot=${outPng}`,
      pathToFileURL(htmlPath).href,
    ], { stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    const timer = setTimeout(() => { child.kill('SIGKILL') }, 90_000)
    child.stderr.on('data', (d) => { stderr += String(d) })
    child.once('error', (error) => { clearTimeout(timer); resolvePromise({ ok: false, reason: String(error) }) })
    child.once('close', (code) => {
      clearTimeout(timer)
      if (code !== 0 || !existsSync(outPng)) return resolvePromise({ ok: false, reason: `chrome exit=${String(code)} ${stderr.slice(-300)}` })
      resolvePromise({ ok: true })
    })
  })
}

async function main() {
  const outDir = resolve(repoRoot, arg('--out', 'tmp/stitch-baseline-27'))
  const summaryPath = resolve(repoRoot, arg('--summary', join(outDir, 'baseline-render-summary.json')))
  const budget = positiveIntegerArg('--budget', 8000)
  const requestedWorkers = positiveIntegerArg('--workers', 5)
  const workers = Math.min(requestedWorkers, availableParallelism())
  const force = process.argv.includes('--force')

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const entries = Object.entries(manifest.screens)
  if (entries.length === 0) throw new Error('viewport manifest screens 为空')
  mkdirSync(outDir, { recursive: true })
  mkdirSync(dirname(summaryPath), { recursive: true })
  const previousScreens = readPreviousScreens(summaryPath)

  const results = []
  let next = 0
  let done = 0
  let failed = 0
  async function worker() {
    while (true) {
      const i = next++
      if (i >= entries.length) return
      const [screenId, viewport] = entries[i]
      const outPng = join(outDir, `${screenId}.png`)
      const htmlPath = join(htmlRoot, `${screenId}.html`)
      const rec = { screenId, width: viewport.width, height: viewport.height }
      let reused = false
      let ok = false
      let reason = null
      try {
        if (!existsSync(htmlPath)) throw new Error(`baseline HTML missing: ${htmlPath}`)
        const sourceSha256 = sha256(readFileSync(htmlPath))
        rec.sourceSha256 = sourceSha256
        if (!force && existsSync(outPng)) {
          const pngBytes = readFileSync(outPng)
          const pngSize = readPngSize(pngBytes)
          const pngSha256 = sha256(pngBytes)
          const prev = previousScreens.get(screenId)
          if (
            prev !== undefined
            && prev.error === undefined
            && prev.sourceSha256 === sourceSha256
            && prev.sha256 === pngSha256
            && prev.width === viewport.width
            && prev.height === viewport.height
            && pngSize !== null
            && pngSize.width === viewport.width
            && pngSize.height === viewport.height
            && (prev.pngBytes === undefined || prev.pngBytes === pngBytes.length)
          ) {
            ok = true
            reused = true
            rec.pngBytes = pngBytes.length
            rec.sha256 = pngSha256
          }
        }
        if (!ok) {
          // 无头 Chrome 并发启动偶发 code_sign_clone 竞态（exit=null），顺序重试最多 3 次。
          for (let attempt = 1; attempt <= 3 && !ok; attempt += 1) {
            rmSync(outPng, { force: true })
            const r = await runChrome(screenId, viewport.width, viewport.height, outPng, budget)
            if (r.ok) {
              const pngBytes = readFileSync(outPng)
              const pngSize = readPngSize(pngBytes)
              if (pngSize !== null && pngSize.width === viewport.width && pngSize.height === viewport.height) {
                ok = true
                rec.pngBytes = pngBytes.length
                rec.sha256 = sha256(pngBytes)
                reason = null
              } else {
                reason = `png size ${pngSize?.width ?? '?'}x${pngSize?.height ?? '?'} != ${viewport.width}x${viewport.height}`
              }
            } else reason = r.reason
            if (!ok && attempt < 3) await new Promise((resolveDelay) => setTimeout(resolveDelay, 500 * attempt))
          }
        }
      } catch (error) {
        reason = error instanceof Error ? error.message : String(error)
      }
      if (ok) {
        rec.reused = reused
      } else {
        rec.error = reason ?? 'unknown error'
        failed += 1
      }
      results.push(rec)
      done += 1
      if (done % 10 === 0 || done === entries.length) process.stdout.write(`[baseline-render] ${done}/${entries.length} (failed=${failed})\n`)
    }
  }
  await Promise.all(Array.from({ length: workers }, () => worker()))

  results.sort((a, b) => a.screenId.localeCompare(b.screenId))
  const summary = {
    schema: SUMMARY_SCHEMA,
    kind: 'stitch-sageos-2.7-baseline-render',
    createdAt: new Date().toISOString(),
    manifest: 'docs/specs/stitch-27-viewport-manifest.json',
    htmlRoot: 'assets/stitch-design-system/baseline/2.7',
    outDir: outDir.startsWith(repoRoot + '/') ? outDir.slice(repoRoot.length + 1) : outDir,
    renderer: { engine: 'Ego Lite / Chromium (headless=new)', virtualTimeBudgetMs: budget },
    counts: { expected: entries.length, rendered: results.filter((r) => r.error === undefined).length, reused: results.filter((r) => r.reused === true).length, failed },
    screens: results,
  }
  writeFileSync(summaryPath, JSON.stringify(summary, null, 2) + '\n')
  process.stdout.write(`[baseline-render] summary -> ${summaryPath}\n`)
  process.stdout.write(JSON.stringify(summary.counts) + '\n')
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((error) => { console.error(error); process.exit(1) })
