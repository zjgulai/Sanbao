#!/usr/bin/env node
/**
 * T-09 五屏视觉对比试点 —— orchestrator。
 *
 * 1. 渲染所选 5 屏基准 HTML → baseline PNG（无头 Chrome，按 baseline index 的 viewport）。
 * 2. materialize 一个临时 SAGE_ROOT，用 Electron 探针启动真实 Sage 主进程，按页点击并同视口截图 → candidate PNG。
 * 3. 对每屏运行 `scripts/visual-fidelity/compare.mjs <baseline> <candidate> --control <control> --json`。
 * 4. 把读数落盘到 evidence 目录（不修改 contract.status）。
 *
 * usage: node scripts/visual-fidelity/stitch-pilot.mjs [--out <dir>]
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const shellRoot = join(repoRoot, 'apps', 'sage-shell')
const chromeBin = process.env.CHROME_BIN ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const electronBin = join(shellRoot, 'node_modules', 'electron', 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron')
const probePath = join(repoRoot, 'scripts', 'visual-fidelity', 'stitch-pilot-probe.mjs')
const comparePath = join(repoRoot, 'scripts', 'visual-fidelity', 'compare.mjs')

const args = process.argv.slice(2)
const outIdx = args.indexOf('--out')
const outDir = resolve(repoRoot, outIdx >= 0 ? args[outIdx + 1] : 'docs/notes/implemented/surface/evidence/2026-12-16-stitch-t09-pilot')

const SCREENS = [
  {
    id: 'new-task-1280x884',
    screenId: 'node_7122358522196340610',
    title: 'App端 · 03 新建任务',
    viewport: { width: 1280, height: 884 },
    appPage: '新任务',
    appPageMatch: 'exact',
    controlScreenId: 'node_8551278938256812716',
  },
  {
    id: 'workflow-1280x884',
    screenId: 'node_8551278938256812716',
    title: 'App端 · A01 工作流',
    viewport: { width: 1280, height: 884 },
    appPage: '工作流',
    appPageMatch: 'exact',
    controlScreenId: 'node_7122358522196340610',
  },
  {
    id: 'conversation-canvas-1440x1024',
    screenId: 'node_15036800567861827009',
    title: 'Sage 2.7 圆角会话画布与输入区',
    viewport: { width: 1440, height: 1024 },
    appPage: '新任务',
    appPageMatch: 'approximate',
    controlScreenId: 'node_4377864920773457872',
  },
  {
    id: 'settings-narrow-800x1024',
    screenId: 'node_1116639642667508246',
    title: 'App端 · 106 极窄窗口 800 设置与企业管理',
    viewport: { width: 800, height: 1024 },
    appPage: '账号与设置',
    appPageMatch: 'approximate',
    controlCandidateId: 'control-app-newtask-800x1024',
  },
  {
    id: 'settings-billing-1280x884',
    screenId: 'node_13479630322728804461',
    title: 'App端 · A13 账号与设置 › 用量与账单',
    viewport: { width: 1280, height: 884 },
    appPage: '账号与设置',
    appPageMatch: 'exact',
    controlScreenId: 'node_7122358522196340610',
  },
]

const probeOrder = ['new-task-1280x884', 'workflow-1280x884', 'conversation-canvas-1440x1024', 'settings-narrow-800x1024', 'settings-billing-1280x884']
const CONTROL_PROBES = [
  { id: 'control-app-newtask-800x1024', screenId: null, viewport: { width: 800, height: 1024 }, appPage: '新任务' },
]

function run(command, argv, options = {}) {
  const result = spawnSync(command, argv, { encoding: 'utf8', timeout: 240_000, ...options })
  if (result.error) throw result.error
  return result
}

function readPngSize(file) {
  const buf = readFileSync(file)
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) throw new Error(`not a PNG: ${file}`)
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bytes: buf.length }
}

function renderBaseline(screen, outPath) {
  if (existsSync(outPath)) return { reused: true }
  const htmlPath = join(repoRoot, 'assets', 'stitch-design-system', 'baseline', '2.7', `${screen.screenId}.html`)
  if (!existsSync(htmlPath)) throw new Error(`baseline HTML missing: ${htmlPath}`)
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
  return { reused: false }
}

function main() {
  mkdirSync(outDir, { recursive: true })
  console.log(`[stitch-pilot] out=${outDir}`)

  // 1) 基准 PNG（含 control 专用屏的渲染；control 已作为主基线时直接复用）
  const baselineCache = new Map()
  for (const s of SCREENS) {
    const file = join(outDir, `baseline-${s.id}.png`)
    const r = renderBaseline(s, file)
    const size = readPngSize(file)
    if (size.width !== s.viewport.width || size.height !== s.viewport.height) {
      throw new Error(`baseline ${s.id} size ${size.width}x${size.height} != ${s.viewport.width}x${s.viewport.height}`)
    }
    baselineCache.set(s.screenId, file)
    console.log(`[stitch-pilot] baseline ${s.id}: ${size.width}x${size.height} ${size.bytes}B${r.reused ? ' (reused)' : ''}`)
  }
  for (const s of SCREENS) {
    if (s.controlScreenId === undefined || baselineCache.has(s.controlScreenId)) continue
    const controlFile = join(outDir, `control-${s.controlScreenId}.png`)
    const controlScreen = { screenId: s.controlScreenId, viewport: s.viewport }
    renderBaseline(controlScreen, controlFile)
    const size = readPngSize(controlFile)
    if (size.width !== s.viewport.width || size.height !== s.viewport.height) {
      throw new Error(`control ${s.controlScreenId} size ${size.width}x${size.height} != ${s.viewport.width}x${s.viewport.height}`)
    }
    baselineCache.set(s.controlScreenId, controlFile)
    console.log(`[stitch-pilot] control ${s.controlScreenId}: ${size.width}x${size.height} ${size.bytes}B`)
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
    console.log('[stitch-pilot] materialize done')

    const baseTargets = probeOrder.map((id) => {
      const s = SCREENS.find((x) => x.id === id)
      return { id: s.id, screenId: s.screenId, viewport: s.viewport, appPage: s.appPage }
    })
    // 把控制屏插在首屏之后，避免从「账号与设置」页切回导航的不可靠路径
    const probeTargets = [baseTargets[0], ...CONTROL_PROBES, ...baseTargets.slice(1)]
    const probeEnv = { ...process.env, SAGE_ROOT: root, SAGE_PILOT_OUT: outDir, SAGE_PILOT_TARGETS: JSON.stringify(probeTargets) }
    delete probeEnv.ELECTRON_RUN_AS_NODE
    const probe = run(electronBin, [probePath], { cwd: shellRoot, env: probeEnv, timeout: 300_000 })
    if (probe.status !== 0) {
      throw new Error(`probe failed (status=${String(probe.status)}):\nSTDOUT:${probe.stdout.slice(-1000)}\nSTDERR:${probe.stderr.slice(-1500)}`)
    }
    probeResult = JSON.parse(readFileSync(join(outDir, 'probe-results.json'), 'utf8'))
    console.log('[stitch-pilot] probe capture done: ' + probeResult.map((p) => `${p.id}=${p.innerWidth}x${p.innerHeight}@${p.dpr}`).join(', '))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }

  // 3) compare
  const summary = {
    schema: 'sage.stitch-t09-pilot.v1',
    createdAt: new Date().toISOString(),
    description: 'T-09 5屏试点：baseline（Chrome headless 渲染 baseline/2.7 HTML）+ candidate（Sage 实机 Electron 截图）+ compare v2（含同尺寸阳性对照）',
    instrument: { compare: 'scripts/visual-fidelity/compare.mjs', schema: 'sage.visual-fidelity.compare.v2' },
    screens: [],
  }
  for (const s of SCREENS) {
    const baselineFile = join(outDir, `baseline-${s.id}.png`)
    const candidateFile = join(outDir, `candidate-${s.id}.png`)
    const controlFile = s.controlCandidateId !== undefined
      ? join(outDir, `candidate-${s.controlCandidateId}.png`)
      : (baselineCache.get(s.controlScreenId) ?? join(outDir, `control-${s.controlScreenId}.png`))
    const compareOut = join(outDir, `compare-${s.id}.json`)
    const cmp = run(process.execPath, [comparePath, baselineFile, candidateFile, '--control', controlFile, '--json'])
    let parsed = null
    try { parsed = JSON.parse(cmp.stdout) } catch { /* keep null */ }
    if (parsed !== null) writeFileSync(compareOut, JSON.stringify(parsed, null, 2))
    const b = readPngSize(baselineFile)
    const c = readPngSize(candidateFile)
    summary.screens.push({
      id: s.id,
      screenId: s.screenId,
      title: s.title,
      viewport: s.viewport,
      appPage: s.appPage,
      appPageMatch: s.appPageMatch,
      baseline: { file: baselineFile.slice(repoRoot.length + 1), width: b.width, height: b.height, bytes: b.bytes },
      candidate: { file: candidateFile.slice(repoRoot.length + 1), width: c.width, height: c.height, bytes: c.bytes },
      control: { screenId: s.controlScreenId ?? null, candidateId: s.controlCandidateId ?? null, file: controlFile.slice(repoRoot.length + 1) },
      compareExitCode: cmp.status,
      verdict: parsed?.verdict ?? null,
      alignmentRatio: parsed?.alignmentRatio ?? null,
      regionsTotal: parsed?.regionsTotal ?? null,
      regionsScored: parsed?.regionsScored ?? null,
      regionsMatched: parsed?.regionsMatched ?? null,
      regionsFlat: parsed?.regionsFlat ?? null,
      controlAlignmentRatio: parsed?.control?.alignmentRatio ?? null,
      controlRegionsScored: parsed?.control?.regionsScored ?? null,
      compareFile: compareOut.slice(repoRoot.length + 1),
    })
  }
  writeFileSync(join(outDir, 'pilot-summary.json'), JSON.stringify(summary, null, 2))
  console.log(JSON.stringify(summary.screens.map((s) => ({
    id: s.id, viewport: `${s.viewport.width}x${s.viewport.height}`, verdict: s.verdict,
    ratio: s.alignmentRatio, scored: s.regionsScored, flat: s.regionsFlat, control: s.controlAlignmentRatio,
    exit: s.compareExitCode,
  })), null, 1))
}

main()
