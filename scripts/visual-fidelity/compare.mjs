#!/usr/bin/env node
/**
 * Stitch 视觉对比器 v2 —— CLI 壳。
 *
 * ## 退出码即契约
 *
 * - `0` pass：本次 ratio 达到阈值，**且**阳性对照的 ratio 严格低于本次（证明仪器有区分力）。
 * - `1` fail：本次 ratio 未达阈值。
 * - `2` invalid：输入不可读、尺寸不符、**或阳性对照没有区分力**（本次结果无效，不许报绿）。
 *
 * ## 为什么要有阳性对照
 *
 * v1 的阴性对照（外观页 vs 常规页）同样得 1.000，说明它在当时的材料上没有区分力
 * （`docs/notes/implemented/surface/2026-10-21-p06-appearance-visual-signoff.md`）。
 * 一台无法自证有区分力的仪器，它的 ratio 数字**没有信息量**——不管多高。
 *
 * 所以每次运行都要同时比一张「同尺寸、已知不同」的对照图。若对照的 ratio 不低于本次，
 * 说明本次「高分」只是分辨率不足导致的假象，本次结果记 `invalid`。
 *
 * ## 用法
 *
 * ```sh
 * node scripts/visual-fidelity/compare.mjs <baseline.png> <candidate.png> [options]
 *   --control <png>     阳性对照（必须提供，否则退 2）
 *   --grid <n>          网格边长，默认 12
 *   --threshold <r>     ratio 阈值，默认 0.9
 *   --json              输出机器可读 JSON
 * ```
 */
import { readFileSync, writeSync } from 'node:fs'

import {
  compareRegions,
  decodePngStrict,
  sampleRegions,
} from './compare-core.mjs'

export const EVIDENCE_SCHEMA = 'sage.visual-fidelity.compare.v2'

function parseArgs(argv) {
  const args = {
    baseline: null,
    candidate: null,
    control: null,
    grid: Number(process.env.VF_GRID ?? 12),
    threshold: 0.9,
    json: false,
  }
  const positional = []
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (token === '--control') args.control = argv[++i]
    else if (token === '--grid') args.grid = Number(argv[++i])
    else if (token === '--threshold') args.threshold = Number(argv[++i])
    else if (token === '--json') args.json = true
    else if (token.startsWith('--')) throw new Error(`未知参数：${token}`)
    else positional.push(token)
  }
  ;[args.baseline, args.candidate] = positional
  return args
}

/** 读并严格解码一张 PNG；不可读时返回带原因的结果。 */
function loadImage(path, label) {
  let bytes
  try {
    bytes = readFileSync(path)
  } catch (error) {
    return { ok: false, reason: `${label} 读不到：${error instanceof Error ? error.message : String(error)}` }
  }
  const image = decodePngStrict(bytes)
  if (image === null) {
    return { ok: false, reason: `${label} 不是受支持的 PNG（要求 bitDepth=8、colorType∈{2,6}、interlace=0、compression=0）` }
  }
  return { ok: true, image }
}

/**
 * 跑一次比较（纯逻辑，供 CLI 与单测共用）。
 *
 * @param {{baseline: string, candidate: string, control: string|null, grid: number, threshold: number, load: (path: string, label: string) => {ok: boolean, image?: object, reason?: string}}} options
 */
export function runComparison(options) {
  const load = options.load
  const baseline = load(options.baseline, '基准图')
  if (!baseline.ok) return { status: 'invalid', reason: baseline.reason, evidence: null }
  const candidate = load(options.candidate, '候选图')
  if (!candidate.ok) return { status: 'invalid', reason: candidate.reason, evidence: null }
  if (baseline.image.width !== candidate.image.width || baseline.image.height !== candidate.image.height) {
    return {
      status: 'invalid',
      reason: `尺寸不符：基准 ${baseline.image.width}×${baseline.image.height}，候选 ${candidate.image.width}×${candidate.image.height}——尺寸不同不可比`,
      evidence: null,
    }
  }

  const grid = options.grid
  const baseRegions = sampleRegions(baseline.image, grid)
  const candidateRegions = sampleRegions(candidate.image, grid)
  const main = compareRegions(baseRegions, candidateRegions)

  // 阳性对照：同尺寸、已知不同。若它没有区分力，本次结果无效。
  let control = null
  if (options.control !== null) {
    const controlImage = load(options.control, '阳性对照图')
    if (!controlImage.ok) return { status: 'invalid', reason: controlImage.reason, evidence: null }
    if (controlImage.image.width !== baseline.image.width || controlImage.image.height !== baseline.image.height) {
      return { status: 'invalid', reason: '阳性对照图尺寸与基准不符', evidence: null }
    }
    const controlRegions = sampleRegions(controlImage.image, grid)
    control = compareRegions(baseRegions, controlRegions)
  }

  const ratio = main.ratio
  const evidence = {
    schema: EVIDENCE_SCHEMA,
    verdict: 'pending',
    grid,
    threshold: options.threshold,
    baseline: { path: options.baseline, width: baseline.image.width, height: baseline.image.height },
    candidate: { path: options.candidate, width: candidate.image.width, height: candidate.image.height },
    regionsTotal: main.perRegion.length,
    regionsScored: main.scored,
    regionsMatched: main.matched,
    regionsFlat: main.flatRegions,
    alignmentRatio: ratio,
    control: control === null ? null : {
      path: options.control,
      alignmentRatio: control.ratio,
      regionsScored: control.scored,
    },
    perRegion: main.perRegion,
  }

  if (ratio === null) {
    evidence.verdict = 'invalid'
    return { status: 'invalid', reason: '所有区域都是平坦区，没有可比对象——那不是「一致」，是「没有信息」', evidence }
  }
  if (control === null) {
    evidence.verdict = 'invalid'
    return { status: 'invalid', reason: '缺少阳性对照：仪器无法自证有区分力，本次结果不作数', evidence }
  }
  if (control.ratio !== null && control.ratio >= ratio) {
    evidence.verdict = 'invalid'
    return {
      status: 'invalid',
      reason: `阳性对照的 ratio（${control.ratio}）不低于本次（${ratio}）——本次高分只是分辨率不足的假象，仪器无区分力`,
      evidence,
    }
  }
  if (ratio < options.threshold) {
    evidence.verdict = 'failed'
    return { status: 'fail', reason: `ratio ${ratio} < 阈值 ${options.threshold}`, evidence }
  }
  evidence.verdict = 'passed'
  return { status: 'pass', reason: `ratio ${ratio} >= 阈值 ${options.threshold}，且阳性对照 ${String(control.ratio)} 有区分力`, evidence }
}

function main() {
  let args
  try {
    args = parseArgs(process.argv.slice(2))
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exit(2)
  }
  if (args.baseline === null || args.candidate === null) {
    process.stderr.write('用法：compare.mjs <baseline.png> <candidate.png> [--control <png>] [--grid n] [--threshold r] [--json]\n')
    process.exit(2)
  }
  const result = runComparison({
    baseline: args.baseline,
    candidate: args.candidate,
    control: args.control,
    grid: args.grid,
    threshold: args.threshold,
    load: loadImage,
  })
  // 同步写 fd 1：`process.stdout.write` + `process.exit` 在管道下会丢掉未刷写的尾部，
  // 网格 ≥16 的 JSON 曾被截断成非法输出（T-09 试点实测）。
  if (args.json) {
    writeSync(1, `${JSON.stringify(result.evidence ?? { verdict: result.status, reason: result.reason }, null, 1)}\n`)
  } else {
    writeSync(1, `${result.status}: ${result.reason}\n`)
  }
  process.exit(result.status === 'pass' ? 0 : result.status === 'fail' ? 1 : 2)
}

if (process.argv[1] !== undefined && import.meta.url === `file://${process.argv[1]}`) {
  main()
}
