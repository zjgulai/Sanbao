#!/usr/bin/env node
/**
 * T-09 视觉对比 orchestrator（suite: pilot 五屏试点 / app13 十三实机页）。
 *
 * 1. 渲染所选屏基准 HTML → baseline PNG（优先校验并复用 canonical 全量基准缓存
 *    tmp/stitch-baseline-27 + render-summary；缺失或来源/PNG 校验失败时用无头 Chrome 现渲）。
 * 2. materialize 一个临时 SAGE_ROOT，用 Electron 探针启动真实 Sage 主进程，按页点击并同视口截图 → candidate PNG。
 * 3. 对每屏运行 `scripts/visual-fidelity/compare.mjs <baseline> <candidate> --control <control> --grid 12 --threshold 0.9 --json`。
 * 4. 把读数落盘到 evidence 目录（不修改 contract.status；验收口径归 gate 与 T-10）。
 *
 * usage: node scripts/visual-fidelity/stitch-pilot.mjs [--suite pilot|app13] [--out <dir>]
 */
import { spawnSync } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { resolveSageBrowserExecutable } from '../lib/browser-executable.mjs'
import { nodeCommand } from '../lib/real-node.mjs'
import {
  BASELINE_RENDER_SUMMARY_REL_PATH,
  COMPARE_GRID,
  COMPARE_THRESHOLD,
  SUITES,
} from './stitch-suites.mjs'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const shellRoot = join(repoRoot, 'apps', 'sage-shell')
const chromeBin = resolveSageBrowserExecutable() ?? '/Applications/ego lite.app/Contents/MacOS/ego lite'
const electronBin = join(shellRoot, 'node_modules', 'electron', 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron')
const probePath = join(repoRoot, 'scripts', 'visual-fidelity', 'stitch-pilot-probe.mjs')
const comparePath = join(repoRoot, 'scripts', 'visual-fidelity', 'compare.mjs')
const baselineHtmlRoot = join(repoRoot, 'assets', 'stitch-design-system', 'baseline', '2.7')
const BASELINE_RENDER_SCHEMA = 'sage.stitch-t09-baseline-render.v1'
const VERDICT_TO_EXIT = { passed: 0, failed: 1, invalid: 2 }

const args = process.argv.slice(2)
const argValue = (name, fallback) => {
  const i = args.indexOf(name)
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback
}
const suiteName = argValue('--suite', 'pilot')
const suite = SUITES[suiteName]
if (suite === undefined) {
  throw new Error(`unknown --suite: ${suiteName} (expected one of: ${Object.keys(SUITES).join(', ')})`)
}
const SCREENS = suite.screens
const probeOrder = SCREENS.map((s) => s.id)
const outDir = resolve(repoRoot, argValue('--out', suite.defaultOut))

function run(command, argv, options = {}) {
  const result = spawnSync(command, argv, { encoding: 'utf8', timeout: 240_000, ...options })
  if (result.error) throw result.error
  return result
}

function readPngInfo(file) {
  const buf = readFileSync(file)
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) throw new Error(`not a PNG: ${file}`)
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    bytes: buf.length,
    sha256: createHash('sha256').update(buf).digest('hex'),
  }
}

function repoRelativePath(value) {
  return typeof value === 'string' && value.startsWith(repoRoot + '/') ? value.slice(repoRoot.length + 1) : value
}

function sha256File(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

function loadCanonicalBaseline() {
  const summaryFile = join(repoRoot, BASELINE_RENDER_SUMMARY_REL_PATH)
  if (!existsSync(summaryFile)) return { byScreenId: new Map(), outDir: null }
  try {
    const parsed = JSON.parse(readFileSync(summaryFile, 'utf8'))
    if (parsed?.schema !== BASELINE_RENDER_SCHEMA || !Array.isArray(parsed.screens)) {
      return { byScreenId: new Map(), outDir: null }
    }
    const byScreenId = new Map()
    for (const rec of parsed.screens) {
      if (typeof rec?.screenId === 'string') byScreenId.set(rec.screenId, rec)
    }
    const outDirResolved = typeof parsed.outDir === 'string' && parsed.outDir !== ''
      ? resolve(repoRoot, parsed.outDir)
      : (suite.baselineReuseDir !== null ? resolve(repoRoot, suite.baselineReuseDir) : null)
    return { byScreenId, outDir: outDirResolved }
  } catch {
    return { byScreenId: new Map(), outDir: null }
  }
}

function tryReuseCanonicalBaseline(canonical, screen) {
  if (canonical.outDir === null) return null
  const rec = canonical.byScreenId.get(screen.screenId)
  if (rec === undefined || rec.error !== undefined) return null
  const htmlPath = join(baselineHtmlRoot, `${screen.screenId}.html`)
  if (!existsSync(htmlPath)) return null
  const sourceSha256 = sha256File(htmlPath)
  if (typeof rec.sourceSha256 !== 'string' || rec.sourceSha256 !== sourceSha256) return null
  if (rec.width !== screen.viewport.width || rec.height !== screen.viewport.height) return null
  const cachePath = join(canonical.outDir, `${screen.screenId}.png`)
  if (!existsSync(cachePath)) return null
  let info
  try {
    info = readPngInfo(cachePath)
  } catch {
    return null
  }
  if (info.width !== screen.viewport.width || info.height !== screen.viewport.height) return null
  if (typeof rec.sha256 !== 'string' || rec.sha256 !== info.sha256) return null
  if (rec.pngBytes !== undefined && rec.pngBytes !== info.bytes) return null
  return { cachePath, sourceSha256, info }
}

function renderBaseline(canonical, screen, outPath) {
  const reused = tryReuseCanonicalBaseline(canonical, screen)
  if (reused !== null) {
    copyFileSync(reused.cachePath, outPath)
    return {
      reused: true,
      source: 'cache',
      width: reused.info.width,
      height: reused.info.height,
      bytes: reused.info.bytes,
      sha256: reused.info.sha256,
      sourceSha256: reused.sourceSha256,
    }
  }
  const htmlPath = join(baselineHtmlRoot, `${screen.screenId}.html`)
  if (!existsSync(htmlPath)) throw new Error(`baseline HTML missing: ${htmlPath}`)
  const sourceSha256 = sha256File(htmlPath)
  rmSync(outPath, { force: true })
  const result = run(chromeBin, [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    `--window-size=${screen.viewport.width},${screen.viewport.height}`,
    '--virtual-time-budget=8000',
    `--screenshot=${outPath}`,
    pathToFileURL(htmlPath).href,
  ])
  if (result.status !== 0 || !existsSync(outPath)) {
    throw new Error(`chrome baseline render failed for ${screen.screenId} (status=${String(result.status)}):\n${result.stderr.slice(-800)}`)
  }
  const info = readPngInfo(outPath)
  return {
    reused: false,
    source: 'rendered',
    width: info.width,
    height: info.height,
    bytes: info.bytes,
    sha256: info.sha256,
    sourceSha256,
  }
}

function validateProbeResults(probeResults, probeTargets) {
  if (!Array.isArray(probeResults)) throw new Error('probe-results.json must be an array')
  const expectedById = new Map()
  for (const target of probeTargets) {
    if (typeof target?.id !== 'string' || expectedById.has(target.id)) {
      throw new Error(`duplicate or invalid probe target id: ${String(target?.id)}`)
    }
    expectedById.set(target.id, target)
  }
  if (probeResults.length !== expectedById.size) {
    throw new Error(`probe-results count mismatch: got ${probeResults.length}, expected ${expectedById.size}`)
  }
  const seen = new Set()
  for (const result of probeResults) {
    const id = result?.id
    if (typeof id !== 'string' || !expectedById.has(id)) {
      throw new Error(`probe-results id not in targets: ${String(id)}`)
    }
    if (seen.has(id)) throw new Error(`probe-results duplicate id: ${id}`)
    seen.add(id)
    const target = expectedById.get(id)
    if (result.screenId !== target.screenId) {
      throw new Error(`probe-results screenId mismatch for ${id}: ${String(result.screenId)} != ${String(target.screenId)}`)
    }
    if (result.innerWidth !== target.viewport.width || result.innerHeight !== target.viewport.height) {
      throw new Error(
        `probe-results viewport mismatch for ${id}: ${String(result.innerWidth)}x${String(result.innerHeight)} != ${target.viewport.width}x${target.viewport.height}`,
      )
    }
    if (result.dpr !== 1) {
      throw new Error(`probe-results dpr must be 1 for ${id}: ${String(result.dpr)}`)
    }
  }
  for (const target of probeTargets) {
    if (!seen.has(target.id)) throw new Error(`probe-results missing target: ${target.id}`)
  }
}

async function seedRealisticPilotRoot(root) {
  const { resolveSagePaths, ensureSageDirectoriesSync } = await import(pathToFileURL(join(shellRoot, 'lib', 'profile', 'paths.js')).href)
  const { createDraftStore } = await import(pathToFileURL(join(shellRoot, 'lib', 'main', 'matter', 'draft-store.js')).href)
  const { createPendingInputs } = await import(pathToFileURL(join(shellRoot, 'lib', 'main', 'session', 'pending-inputs.js')).href)
  const paths = resolveSagePaths({ home: homedir(), platform: process.platform, root })
  ensureSageDirectoriesSync(paths)
  const baseTime = Date.now() - 60_000
  let step = 0
  const nextNow = () => new Date(baseTime + (step += 1000)).toISOString()
  const drafts = createDraftStore({
    draftsDir: paths.draftsDir,
    now: nextNow,
    nextId: () => randomUUID(),
    randomKey: () => randomBytes(32),
  })
  const pendingInputs = createPendingInputs({
    pendingDir: join(paths.root, 'pending-inputs'),
    now: nextNow,
    nextId: () => randomUUID(),
    randomKey: () => randomBytes(32),
  })
  const seededMatters = [
    {
      matterRef: 'matter:pilot-de-compliance-pack',
      goal: '德国站小家电欧盟 CE 认证、WEEE 回收标贴、包装法 LUCID 年度申报与德语安全警示说明全链路核验台账（含 18 个核心 SKU 逐条合规条款对照与整改节点）',
      deliverable: '德国站 18 个核心 SKU 欧盟合规条款核验与整改台账',
      pendingText: null,
    },
    {
      matterRef: 'matter:pilot-de-ads',
      goal: '德国站 Q4 广告投放结构与保本 ROAS 复盘清单：按 12 个主力 SKU 拆分德语核心词点击率、转化率、ACoS 波动归因与下月预算重分配执行方案',
      deliverable: '德国站 Q4 广告结构优化与预算重分配清单',
      pendingText: null,
    },
    {
      matterRef: 'matter:pilot-de-reviews',
      goal: '整理本周 Amazon 德国站差评归因汇总：聚焦欧标插头规格不兼容、德语说明书缺失与外箱运输破损高频客诉根因及客服话术整改方案',
      deliverable: '德国站差评插头规格与德语说明书缺失根因汇总',
      pendingText: null,
    },
    {
      matterRef: 'matter:pilot-de-invite',
      goal: '德国品牌官网改版与首页文案 A/B 方案协作评审：确认主视觉卖点、德语 FAQ 与退换货合规说明终稿',
      deliverable: '德国站首页文案 A/B 对比方案与改版评审结论',
      pendingText: '请确认本次德国官网首页文案 A/B 方案的优先上线版本。',
    },
    {
      matterRef: 'matter:pilot-de-listing',
      goal: '德国站 Listing 本地化样稿 v1：Amazon.de 五点卖点安全改写、核心关键词覆盖与品牌合规终审报告',
      deliverable: '德国站五点卖点与德语详情页本地化终稿',
      pendingText: '请验收德语 Listing 本地化样稿 v1 并确认是否同步到德国市场进入工作区。',
    },
    {
      matterRef: 'matter:pilot-de-epr',
      goal: '德国 EPR 与 WEEE 合规清单：核验 Amazon.de 包装法 LUCID 系统注册、电池法申报与德语说明书检查表',
      deliverable: 'Amazon.de 包装法 LUCID 系统与 WEEE 注册合规清单',
      pendingText: '请确认德国站小家电目标价格带（€39–69）后再输出最终合规检查表。',
    },
    {
      matterRef: 'matter:pilot-de-competitor',
      goal: '德国站竞品格局调研 · 使用 Jungle Scout 读取竞品销量',
      deliverable: 'Amazon.de 小家电类目前 50 名竞品销量与价格带分析报告',
      pendingText: '是否授权望野本次只读查询 Amazon.de 前 50 名竞品销量估算（约 40 credits）？',
    },
  ]
  for (const item of seededMatters) {
    const created = drafts.create(item.goal, true)
    const draftId = created?.state === 'ready' ? created.drafts[created.drafts.length - 1]?.draftId : undefined
    if (draftId === undefined) continue
    drafts.update(draftId, {
      fields: { goal: item.goal, deliverable: item.deliverable, responsibility: '李明', projectRef: '' },
    }, true)
    drafts.commitConversion(draftId, item.matterRef)
    if (item.pendingText !== null) {
      pendingInputs.pause(item.matterRef)
      pendingInputs.enqueue(item.matterRef, item.pendingText)
    }
  }
}

async function main() {
  mkdirSync(outDir, { recursive: true })
  const summaryPath = join(outDir, suite.summaryName)
  rmSync(summaryPath, { force: true })
  console.log(`[stitch-t09:${suiteName}] out=${outDir}`)

  const canonical = loadCanonicalBaseline()

  // 1) 基准 PNG（含 control 专用屏的渲染；control 已作为主基线时直接复用）
  const baselineCache = new Map()
  const baselineRecords = new Map()
  for (const s of SCREENS) {
    const file = join(outDir, `baseline-${s.id}.png`)
    const r = renderBaseline(canonical, s, file)
    if (r.width !== s.viewport.width || r.height !== s.viewport.height) {
      throw new Error(`baseline ${s.id} size ${r.width}x${r.height} != ${s.viewport.width}x${s.viewport.height}`)
    }
    const record = {
      file: repoRelativePath(file),
      width: r.width,
      height: r.height,
      bytes: r.bytes,
      sha256: r.sha256,
      sourceSha256: r.sourceSha256,
    }
    baselineRecords.set(s.id, record)
    if (!baselineCache.has(s.screenId)) baselineCache.set(s.screenId, { file, record })
    console.log(`[stitch-t09:${suiteName}] baseline ${s.id}: ${r.width}x${r.height} ${r.bytes}B (${r.source})`)
  }
  for (const s of SCREENS) {
    if (s.controlScreenId === undefined || baselineCache.has(s.controlScreenId)) continue
    const controlFile = join(outDir, `control-${s.controlScreenId}.png`)
    const r = renderBaseline(canonical, { screenId: s.controlScreenId, viewport: s.viewport }, controlFile)
    if (r.width !== s.viewport.width || r.height !== s.viewport.height) {
      throw new Error(`control ${s.controlScreenId} size ${r.width}x${r.height} != ${s.viewport.width}x${s.viewport.height}`)
    }
    const record = {
      file: repoRelativePath(controlFile),
      width: r.width,
      height: r.height,
      bytes: r.bytes,
      sha256: r.sha256,
      sourceSha256: r.sourceSha256,
    }
    baselineCache.set(s.controlScreenId, { file: controlFile, record })
    console.log(`[stitch-t09:${suiteName}] control ${s.controlScreenId}: ${r.width}x${r.height} ${r.bytes}B`)
  }

  // 2) 实机截图（临时 root + materialize + Electron 探针）
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'sage-t09-pilot-')))
  let probeResult
  try {
    const mat = run(electronBin, [join(shellRoot, 'scripts', 'materialize.mjs')], {
      cwd: shellRoot,
      env: { ...process.env, SAGE_ROOT: root, ELECTRON_RUN_AS_NODE: '1' },
      timeout: 240_000,
    })
    if (mat.status !== 0) throw new Error(`materialize failed (status=${String(mat.status)}):\n${mat.stderr.slice(-800)}`)
    console.log(`[stitch-t09:${suiteName}] materialize done`)
    if (suiteName === 'app13') {
      await seedRealisticPilotRoot(root)
      console.log(`[stitch-t09:${suiteName}] seeded realistic matters & inbox`)
    }

    const baseTargets = probeOrder.map((id) => {
      const s = SCREENS.find((x) => x.id === id)
      return { id: s.id, screenId: s.screenId, viewport: s.viewport, appPage: s.appPage }
    })
    // 把控制屏插在首屏之后，避免从「账号与设置」页切回导航的不可靠路径
    const probeTargets = suite.controlProbes.length === 0
      ? baseTargets
      : [baseTargets[0], ...suite.controlProbes, ...baseTargets.slice(1)]
    const probeEnv = { ...process.env, SAGE_ROOT: root, SAGE_PILOT_OUT: outDir, SAGE_PILOT_TARGETS: JSON.stringify(probeTargets), SAGE_TRIAL_MODE: '1' }
    delete probeEnv.ELECTRON_RUN_AS_NODE
    const probe = run(electronBin, [probePath], { cwd: shellRoot, env: probeEnv, timeout: 300_000 })
    if (probe.status !== 0) {
      throw new Error(`probe failed (status=${String(probe.status)}):\nSTDOUT:${probe.stdout.slice(-1000)}\nSTDERR:${probe.stderr.slice(-1500)}`)
    }
    probeResult = JSON.parse(readFileSync(join(outDir, 'probe-results.json'), 'utf8'))
    validateProbeResults(probeResult, probeTargets)
    console.log(`[stitch-t09:${suiteName}] probe capture done: ` + probeResult.map((p) => `${p.id}=${p.innerWidth}x${p.innerHeight}@${p.dpr}`).join(', '))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }

  // 3) compare
  const summary = {
    schema: suite.schema,
    createdAt: new Date().toISOString(),
    description: suite.description,
    instrument: { compare: 'scripts/visual-fidelity/compare.mjs', schema: 'sage.visual-fidelity.compare.v2' },
    screens: [],
  }
  for (const s of SCREENS) {
    const baselineFile = join(outDir, `baseline-${s.id}.png`)
    const baselineRecord = baselineRecords.get(s.id)
    if (baselineRecord === undefined) throw new Error(`baseline record missing for ${s.id}`)
    const candidateFile = join(outDir, `candidate-${s.id}.png`)
    const candidateInfo = readPngInfo(candidateFile)
    let controlFile
    let controlRecord
    if (s.controlCandidateId !== undefined) {
      controlFile = join(outDir, `candidate-${s.controlCandidateId}.png`)
      const info = readPngInfo(controlFile)
      controlRecord = {
        file: repoRelativePath(controlFile),
        width: info.width,
        height: info.height,
        bytes: info.bytes,
        sha256: info.sha256,
      }
    } else {
      const cachedControl = baselineCache.get(s.controlScreenId)
      if (cachedControl === undefined) throw new Error(`control missing for screen ${s.id}: ${String(s.controlScreenId)}`)
      controlFile = cachedControl.file
      controlRecord = cachedControl.record
    }
    const compareOut = join(outDir, `compare-${s.id}.json`)
    const { command: nodeBin, env: nodeEnv } = nodeCommand()
    const cmp = run(nodeBin, [
      comparePath,
      baselineFile,
      candidateFile,
      '--control', controlFile,
      '--grid', String(COMPARE_GRID),
      '--threshold', String(COMPARE_THRESHOLD),
      '--json',
    ], { env: nodeEnv })
    let parsed
    try {
      parsed = JSON.parse(cmp.stdout)
    } catch (error) {
      throw new Error(
        `compare invalid JSON for ${s.id}: ${error instanceof Error ? error.message : String(error)}\n` +
        `STDOUT:${String(cmp.stdout).slice(-500)}\nSTDERR:${String(cmp.stderr).slice(-800)}`,
      )
    }
    const expectedExit = VERDICT_TO_EXIT[parsed?.verdict]
    if (expectedExit === undefined) {
      throw new Error(`compare verdict invalid for ${s.id}: ${String(parsed?.verdict)}`)
    }
    if (cmp.status !== expectedExit) {
      throw new Error(`compare exit status mismatch for ${s.id}: exit=${String(cmp.status)} verdict=${parsed.verdict} expected=${expectedExit}`)
    }
    if (parsed.grid !== undefined && parsed.grid !== COMPARE_GRID) {
      throw new Error(`compare grid mismatch for ${s.id}: ${String(parsed.grid)} != ${COMPARE_GRID}`)
    }
    if (parsed.threshold !== undefined && parsed.threshold !== COMPARE_THRESHOLD) {
      throw new Error(`compare threshold mismatch for ${s.id}: ${String(parsed.threshold)} != ${COMPARE_THRESHOLD}`)
    }
    for (const section of ['baseline', 'candidate', 'control']) {
      if (parsed[section] !== null && typeof parsed[section] === 'object' && typeof parsed[section].path === 'string') {
        parsed[section].path = repoRelativePath(parsed[section].path)
      }
    }
    writeFileSync(compareOut, JSON.stringify(parsed, null, 2))
    summary.screens.push({
      id: s.id,
      screenId: s.screenId,
      title: s.title,
      viewport: s.viewport,
      appPage: s.appPage,
      appPageMatch: s.appPageMatch,
      baseline: {
        file: baselineRecord.file,
        width: baselineRecord.width,
        height: baselineRecord.height,
        bytes: baselineRecord.bytes,
        sha256: baselineRecord.sha256,
        sourceSha256: baselineRecord.sourceSha256,
      },
      candidate: {
        file: repoRelativePath(candidateFile),
        width: candidateInfo.width,
        height: candidateInfo.height,
        bytes: candidateInfo.bytes,
        sha256: candidateInfo.sha256,
      },
      control: {
        screenId: s.controlScreenId ?? null,
        candidateId: s.controlCandidateId ?? null,
        file: controlRecord.file,
        width: controlRecord.width,
        height: controlRecord.height,
        bytes: controlRecord.bytes,
        sha256: controlRecord.sha256,
      },
      compareExitCode: cmp.status,
      verdict: parsed?.verdict ?? null,
      alignmentRatio: parsed?.alignmentRatio ?? null,
      regionsTotal: parsed?.regionsTotal ?? null,
      regionsScored: parsed?.regionsScored ?? null,
      regionsMatched: parsed?.regionsMatched ?? null,
      regionsFlat: parsed?.regionsFlat ?? null,
      controlAlignmentRatio: parsed?.control?.alignmentRatio ?? null,
      controlRegionsScored: parsed?.control?.regionsScored ?? null,
      compareFile: repoRelativePath(compareOut),
    })
  }
  writeFileSync(summaryPath, JSON.stringify(summary, null, 2))
  console.log(JSON.stringify(summary.screens.map((s) => ({
    id: s.id, viewport: `${s.viewport.width}x${s.viewport.height}`, verdict: s.verdict,
    ratio: s.alignmentRatio, scored: s.regionsScored, flat: s.regionsFlat, control: s.controlAlignmentRatio,
    exit: s.compareExitCode,
  })), null, 1))
}

await main()
