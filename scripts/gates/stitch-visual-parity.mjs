/**
 * `stitch-visual-parity` —— T-09 逐屏视觉对比的门禁契约。
 *
 * ## 它守什么
 *
 * T-09 的第一批产物是「视口台账 + 5 屏试点证据」；本门禁把这两份数据与基线索引钉在一起，
 * 保证后续扩展到 133 屏时**分母与读数不会静默漂移**：
 *
 * 1. **viewport manifest 与基线索引双向相等**：`docs/specs/stitch-27-viewport-manifest.json`
 *    必须覆盖索引里的全部 133 屏（缺一屏 / 多一屏都判红），每屏 width/height 必须等于
 *    `docs/specs/stitch-27-baseline-index.json` 的 `viewport`；`viewports` 汇总桶的数量必须
 *    等于从索引现场重算的结果，且桶和等于屏数、无重复。
 * 2. **contract.status 分母守恒**：每屏 `contract.status` 必须在允许集合
 *    `pending / implementing / verified / waived / blocked` 内；`index.counts` 的每个桶
 *    必须等于现场统计，且 `expected` 等于屏数。
 * 3. **试点证据与其 compare 输出一致**（5 屏，`pilot-summary.json`）：
 *    - schema 必须是 `sage.stitch-t09-pilot.v1`，屏集合不得为空；
 *    - 每屏 `screenId` 必须在 manifest 中且 `viewport` 相符；
 *    - `baseline` / `candidate` 的宽高必须等于该屏 viewport；
 *    - `compareExitCode` 与 `verdict` 映射必须一致（0↔passed、1↔failed、2↔invalid）；
 *    - `passed` / `failed` 必须满足阳性对照规则（`controlAlignmentRatio < alignmentRatio`）；
 *    - 被引用的 `compare-*.json` 必须存在、schema 为 `sage.visual-fidelity.compare.v2`，
 *      且其中的 verdict / alignmentRatio / control.alignmentRatio 与 summary 一致
 *      （防止 summary 改写读数）。
 *
 * ## 它不守什么
 *
 * 不现场渲染、不调 Chrome / Electron、不重跑 compare（耗时且依赖网络/窗口）；那是
 * `scripts/visual-fidelity/stitch-pilot.mjs` 的射程。本项只钉住已落盘证据与索引的一致性。
 * 也不修改 `contract.status`（T-10 才做验收口径）。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const BASELINE_INDEX_REL_PATH = 'docs/specs/stitch-27-baseline-index.json'
export const VIEWPORT_MANIFEST_REL_PATH = 'docs/specs/stitch-27-viewport-manifest.json'
export const PILOT_SUMMARY_REL_PATH =
  'docs/notes/implemented/surface/evidence/2026-12-16-stitch-t09-pilot/pilot-summary.json'

export const MANIFEST_SCHEMA = 'sage.stitch-27-viewport-manifest.v1'
export const PILOT_SCHEMA = 'sage.stitch-t09-pilot.v1'
export const COMPARE_SCHEMA = 'sage.visual-fidelity.compare.v2'

const ALLOWED_STATUS = ['pending', 'implementing', 'verified', 'waived', 'blocked']
const VERDICT_TO_EXIT = Object.freeze({ passed: 0, failed: 1, invalid: 2 })

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * 校验 viewport manifest、基线索引状态桶与 5 屏试点证据。
 *
 * @param {{repoRoot: string, readFile?: (relPath: string) => string | undefined, pilotSummaryRelPath?: string}} options
 * @returns {{passed: boolean, violations: string[], note: string}}
 */
export function checkStitchVisualParity(options) {
  const { repoRoot } = options
  const read = options.readFile ?? ((rel) => {
    try {
      return readFileSync(join(repoRoot, ...rel.split('/')), 'utf8')
    } catch {
      return undefined
    }
  })
  const pilotRel = options.pilotSummaryRelPath ?? PILOT_SUMMARY_REL_PATH
  const violations = []

  const getJson = (rel, label) => {
    if (typeof rel !== 'string' || rel === '') {
      violations.push(`${label} 路径为空`)
      return null
    }
    const text = read(rel)
    if (typeof text !== 'string' || text === '') {
      violations.push(`${label} 读不到：${rel}`)
      return null
    }
    try {
      return JSON.parse(text)
    } catch (error) {
      violations.push(`${label} 不是合法 JSON（${rel}）：${error instanceof Error ? error.message : String(error)}`)
      return null
    }
  }

  // 0) 读入
  const index = getJson(BASELINE_INDEX_REL_PATH, '基线索引')
  const manifest = getJson(VIEWPORT_MANIFEST_REL_PATH, 'viewport manifest')
  const pilot = getJson(pilotRel, '视觉对比试点读数')

  if (index === null) {
    return { passed: false, violations, note: '基线索引不可读，视觉对比契约无法判定' }
  }

  const screenList = Array.isArray(index.screens) ? index.screens : []
  if (screenList.length === 0) {
    violations.push('基线索引 screens 为空——空射程不得判绿')
    return { passed: false, violations, note: '空射程' }
  }

  // 重复 screenId
  const indexIds = new Set()
  for (const s of screenList) {
    if (typeof s?.screenId !== 'string' || s.screenId === '') {
      violations.push('基线索引存在缺 screenId 的条目')
      continue
    }
    if (indexIds.has(s.screenId)) violations.push(`基线索引 screenId 重复：${s.screenId}`)
    indexIds.add(s.screenId)
  }

  // 1) viewport manifest 与基线索引
  if (manifest !== null) {
    if (manifest.schema !== MANIFEST_SCHEMA) {
      violations.push(`viewport manifest schema 必须为 ${MANIFEST_SCHEMA}（实际 ${String(manifest.schema)}）`)
    }
    if (!isPlainObject(manifest.screens)) {
      violations.push('viewport manifest 缺 screens 映射')
    } else {
      const mKeys = Object.keys(manifest.screens)
      const mKeySet = new Set(mKeys)
      for (const id of indexIds) {
        if (!mKeySet.has(id)) violations.push(`viewport manifest 缺少基线索引屏：${id}`)
      }
      for (const id of mKeys) {
        if (!indexIds.has(id)) violations.push(`viewport manifest 多出基线索引外的屏：${id}`)
      }
      for (const s of screenList) {
        if (typeof s?.screenId !== 'string') continue
        const entry = manifest.screens[s.screenId]
        if (entry === undefined || entry === null) continue
        const iw = s.viewport?.width
        const ih = s.viewport?.height
        if (entry.width !== iw || entry.height !== ih) {
          violations.push(
            `屏 ${s.screenId} 的 manifest viewport (${String(entry.width)}x${String(entry.height)}) ≠ 基线索引 (${String(iw)}x${String(ih)})`,
          )
        }
      }
    }

    // 视口汇总桶
    const expectedBuckets = new Map()
    for (const s of screenList) {
      const w = s?.viewport?.width
      const h = s?.viewport?.height
      const key = `${String(w)}x${String(h)}`
      expectedBuckets.set(key, (expectedBuckets.get(key) ?? 0) + 1)
    }
    if (!Array.isArray(manifest.viewports)) {
      violations.push('viewport manifest 缺 viewports 汇总数组')
    } else {
      const seen = new Set()
      let bucketSum = 0
      for (const v of manifest.viewports) {
        const key = `${String(v?.width)}x${String(v?.height)}`
        if (seen.has(key)) violations.push(`viewport manifest viewports 有重复桶：${key}`)
        seen.add(key)
        const expected = expectedBuckets.get(key)
        if (expected === undefined) {
          violations.push(`viewport manifest viewports 含索引中不存在的桶：${key}`)
        } else if (v.count !== expected) {
          violations.push(`viewport manifest 桶 ${key} count=${String(v.count)} ≠ 现场统计 ${expected}`)
        }
        if (Number.isInteger(v?.count)) bucketSum += v.count
      }
      for (const key of expectedBuckets.keys()) {
        if (!seen.has(key)) violations.push(`viewport manifest viewports 缺桶：${key}`)
      }
      if (bucketSum !== screenList.length) {
        violations.push(`viewport manifest viewports 桶合计 ${bucketSum} ≠ 屏数 ${screenList.length}——分母不守恒`)
      }
      if (manifest.counts?.expected !== screenList.length) {
        violations.push(`viewport manifest counts.expected=${String(manifest.counts?.expected)} ≠ 屏数 ${screenList.length}`)
      }
      if (manifest.counts?.distinctViewports !== manifest.viewports.length) {
        violations.push(
          `viewport manifest counts.distinctViewports=${String(manifest.counts?.distinctViewports)} ≠ viewports 桶数 ${manifest.viewports.length}`,
        )
      }
    }
  }

  // 2) contract.status 状态桶守恒
  const actualStatus = Object.fromEntries(ALLOWED_STATUS.map((k) => [k, 0]))
  for (const s of screenList) {
    const status = s?.contract?.status
    if (!ALLOWED_STATUS.includes(status)) {
      violations.push(`屏 ${String(s?.screenId)} 的 contract.status 非法：${String(status)}`)
      continue
    }
    actualStatus[status] += 1
  }
  if (index.counts?.expected !== screenList.length) {
    violations.push(`基线索引 counts.expected=${String(index.counts?.expected)} ≠ 屏数 ${screenList.length}`)
  }
  for (const key of ALLOWED_STATUS) {
    if (index.counts?.[key] !== actualStatus[key]) {
      violations.push(`基线索引 counts.${key}=${String(index.counts?.[key])} ≠ 现场统计 ${actualStatus[key]}`)
    }
  }

  // 3) 5 屏试点证据合同
  if (pilot !== null) {
    if (pilot.schema !== PILOT_SCHEMA) {
      violations.push(`试点读数 schema 必须为 ${PILOT_SCHEMA}（实际 ${String(pilot.schema)}）`)
    }
    const pilotScreens = Array.isArray(pilot.screens) ? pilot.screens : []
    if (pilotScreens.length === 0) {
      violations.push('试点读数 screens 为空——空射程不得判绿')
    }
    for (const p of pilotScreens) {
      const id = String(p?.id ?? p?.screenId ?? '<unknown>')
      const vp = p?.viewport
      const manifestEntry = isPlainObject(manifest?.screens) ? manifest.screens[p?.screenId] : undefined
      if (manifestEntry === undefined) {
        violations.push(`试点屏 ${id} 的 screenId=${String(p?.screenId)} 不在 viewport manifest`)
      } else if (vp?.width !== manifestEntry.width || vp?.height !== manifestEntry.height) {
        violations.push(
          `试点屏 ${id} 的 viewport (${String(vp?.width)}x${String(vp?.height)}) ≠ manifest (${String(manifestEntry.width)}x${String(manifestEntry.height)})`,
        )
      }
      for (const side of ['baseline', 'candidate']) {
        const img = p?.[side]
        if (img?.width !== vp?.width || img?.height !== vp?.height) {
          violations.push(
            `试点屏 ${id} 的 ${side} 尺寸 (${String(img?.width)}x${String(img?.height)}) ≠ viewport (${String(vp?.width)}x${String(vp?.height)})`,
          )
        }
      }
      const expectedExit = VERDICT_TO_EXIT[p?.verdict]
      if (expectedExit === undefined) {
        violations.push(`试点屏 ${id} 的 verdict 非法：${String(p?.verdict)}`)
      } else if (p?.compareExitCode !== expectedExit) {
        violations.push(`试点屏 ${id} 的 compareExitCode=${String(p?.compareExitCode)} ≠ verdict=${p.verdict} 应有的 ${expectedExit}`)
      }
      const ratio = p?.alignmentRatio
      const controlRatio = p?.controlAlignmentRatio
      if ((p?.verdict === 'passed' || p?.verdict === 'failed')
        && !(typeof ratio === 'number' && typeof controlRatio === 'number' && controlRatio < ratio)) {
        violations.push(
          `试点屏 ${id} 的 verdict=${String(p?.verdict)} 未满足阳性对照规则：control=${String(controlRatio)} 必须 < ratio=${String(ratio)}`,
        )
      }
      const compare = getJson(p?.compareFile, `试点屏 ${id} 的 compare 输出`)
      if (compare !== null) {
        if (compare.schema !== COMPARE_SCHEMA) {
          violations.push(`试点屏 ${id} 的 compare 输出 schema 必须为 ${COMPARE_SCHEMA}（实际 ${String(compare.schema)}）`)
        }
        if (compare.verdict !== p?.verdict) {
          violations.push(`试点屏 ${id} 的 compare.verdict=${String(compare.verdict)} ≠ summary.verdict=${String(p?.verdict)}`)
        }
        if (compare.alignmentRatio !== p?.alignmentRatio) {
          violations.push(`试点屏 ${id} 的 compare.alignmentRatio=${String(compare.alignmentRatio)} ≠ summary=${String(p?.alignmentRatio)}`)
        }
        const cmpControl = compare?.control?.alignmentRatio ?? null
        const summaryControl = p?.controlAlignmentRatio ?? null
        if (cmpControl !== summaryControl) {
          violations.push(`试点屏 ${id} 的 compare.control.alignmentRatio=${String(cmpControl)} ≠ summary=${String(summaryControl)}`)
        }
      }
    }
  }

  const passed = violations.length === 0
  return {
    passed,
    violations,
    note: passed
      ? `viewport manifest 覆盖 ${screenList.length} 屏（与基线索引一致）；contract.status 状态桶守恒；试点证据 ${Array.isArray(pilot?.screens) ? pilot.screens.length : 0} 屏与 compare 输出一致`
      : `stitch-visual-parity 发现 ${violations.length} 条违规`,
  }
}

/**
 * 门禁入口（canonical 结果，expected=1 的契约级校验）。
 * @param {{repoRoot: string}} options
 */
export function runStitchVisualParity(options) {
  const result = checkStitchVisualParity({ repoRoot: options.repoRoot })
  return {
    status: result.passed ? 'pass' : 'fail',
    expected: 1,
    discovered: 1,
    checked: result.passed ? 1 : 0,
    skipped: 0,
    failed: result.passed ? 0 : 1,
    typedSkips: [],
    reason: result.note,
    violations: result.violations,
  }
}
