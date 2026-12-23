/**
 * T-09/T-10 离线证据合同（HISTORICAL-DIGEST-ONLY：仅复核入库历史摘要与 PNG，不是实时截图回归）。
 *
 * 1. viewport manifest、基线索引与出货壳层 sweepPages 分母互相一致。
 * 2. 全量基准渲染 summary 必须覆盖 158 屏，且每屏源摘要等于索引 rawSha256、PNG 尺寸/摘要合法。
 * 3. 试点 5 屏与十三页 summary 必须覆盖固定 suite 全量：每张基准/候选/对照 PNG 真实存在并重算
 *    尺寸、字节数与 sha256；compare 输出必须与 summary 逐项自洽，grid=12、threshold=0.9 冻结；
 *    baseline/comparison 摘要与全量渲染及索引绑定，createdAt 必须合法且不晚于当前时间。
 * 4. T-10：只有 appPageMatch=exact 的读数构成状态验收证据；page（导航同名）与 approximate
 *    只证明采集链路。verified 必须有最近有效读数 passed；waived 必须有 owner/reason 与已有
 *    decisionRef；contract.verdict 必须等于最近有效读数 verdict（无有效读数时为 null）。
 * 5. HISTORICAL-DIGEST-ONLY：不现场渲染、不调 Chrome/Electron；本项仅复核离线证据摘要，与
 *    实时截图回归严格区分，不把历史截图当作当前产品全部视觉状态的证明。
 */
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join, posix } from 'node:path'
import { decodePngStrict } from '../visual-fidelity/compare-core.mjs'
import { SUITES, COMPARE_GRID, COMPARE_THRESHOLD, BASELINE_RENDER_SUMMARY_REL_PATH } from '../visual-fidelity/stitch-suites.mjs'

export const BASELINE_INDEX_REL_PATH = 'docs/specs/stitch-27-baseline-index.json'
export const VIEWPORT_MANIFEST_REL_PATH = 'docs/specs/stitch-27-viewport-manifest.json'
export const SURFACE_CONTRACT_REL_PATH = 'docs/specs/2026-12-12-stitch-27-surface-contract.json'
export const PILOT_SUMMARY_REL_PATH =
  'docs/notes/implemented/surface/evidence/2026-12-16-stitch-t09-pilot/pilot-summary.json'
export { BASELINE_RENDER_SUMMARY_REL_PATH }
export const APP_PAGES_SUMMARY_REL_PATH =
  'docs/notes/implemented/surface/evidence/2026-12-16-stitch-t09-app-pages-13/app-pages-13-summary.json'

export const MANIFEST_SCHEMA = 'sage.stitch-27-viewport-manifest.v1'
export const PILOT_SCHEMA = 'sage.stitch-t09-pilot.v1'
export const APP_PAGES_SCHEMA = 'sage.stitch-t09-app-pages.v1'
export const BASELINE_RENDER_SCHEMA = 'sage.stitch-t09-baseline-render.v1'
export const COMPARE_SCHEMA = 'sage.visual-fidelity.compare.v2'

const ALLOWED_STATUS = ['pending', 'implementing', 'verified', 'waived', 'blocked']
const VERDICT_TO_EXIT = Object.freeze({ passed: 0, failed: 1, invalid: 2 })
const QUALIFYING_PAGE_MATCH = new Set(['exact'])
const SHA256_RE = /^[0-9a-f]{64}$/

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const safePath = (path) => typeof path === 'string' && path !== ''
  && !path.startsWith('/') && !path.includes('\\') && !path.includes(':')
  && !path.split('/').some((part) => part === '..' || part === '.' || part === '')
const ratioValue = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1

function evidenceTime(summary, label, violations) {
  const value = summary.createdAt
  const time = typeof value === 'string' ? Date.parse(value) : NaN
  if (!Number.isFinite(time) || !/^\d{4}-\d{2}-\d{2}T/.test(value) || time > Date.now()) {
    violations.push(`${label} createdAt 缺失、非法或晚于当前时间`)
    return null
  }
  return time
}

/** 图片只读一次；真实 PNG、尺寸、字节数与摘要都必须成立。 */
function imageChecker(readBinary, violations) {
  const cache = new Map()
  return (record, viewport, label) => {
    if (!safePath(record?.file)) {
      violations.push(`${label} 图片路径不是安全仓内相对路径`)
      return
    }
    let actual = cache.get(record.file)
    if (actual === undefined) {
      try {
        const bytes = readBinary(record.file)
        const image = decodePngStrict(bytes)
        actual = image === null ? null : { width: image.width, height: image.height, bytes: bytes.length, sha256: digest(bytes) }
      } catch { actual = null }
      cache.set(record.file, actual)
    }
    if (actual === null) {
      violations.push(`${label} 图片缺失或不是有效 PNG：${record.file}`)
      return
    }
    for (const key of ['width', 'height', 'bytes', 'sha256']) {
      if (record[key] !== actual[key]) violations.push(`${label} 图片 ${key} 与真实 PNG 不一致`)
    }
    if (actual.width !== viewport?.width || actual.height !== viewport?.height) {
      violations.push(`${label} 真实图片尺寸与 viewport 不一致`)
    }
  }
}

function compareContract(compare, p, label, violations) {
  if (compare.schema !== COMPARE_SCHEMA) violations.push(`${label} compare schema 非法`)
  if (compare.grid !== COMPARE_GRID || compare.threshold !== COMPARE_THRESHOLD) {
    violations.push(`${label} compare grid/threshold 与冻结参数不一致`)
  }
  for (const key of ['verdict', 'alignmentRatio', 'regionsTotal', 'regionsScored', 'regionsMatched', 'regionsFlat']) {
    if (compare[key] !== p[key]) violations.push(`${label} compare.${key} 与 summary 不一致`)
  }
  for (const side of ['baseline', 'candidate', 'control']) {
    if (compare[side]?.path !== p[side]?.file) violations.push(`${label} compare.${side}.path 与图片引用不一致`)
    if (side !== 'control' && (compare[side]?.width !== p.viewport?.width || compare[side]?.height !== p.viewport?.height)) {
      violations.push(`${label} compare.${side} 尺寸与 viewport 不一致`)
    }
  }
  if ((compare.control?.alignmentRatio ?? null) !== (p.controlAlignmentRatio ?? null)) {
    violations.push(`${label} compare.control.alignmentRatio 与 summary 不一致`)
  }
  if (compare.control?.regionsScored !== p.controlRegionsScored) violations.push(`${label} control 分母不一致`)
  const { regionsTotal: total, regionsScored: scored, regionsMatched: matched, regionsFlat: flat } = compare
  if (![total, scored, matched, flat].every((n) => Number.isInteger(n) && n >= 0)
    || total !== COMPARE_GRID ** 2 || flat + scored !== total || matched > scored) {
    violations.push(`${label} compare 区域分母不守恒`)
  }
  const ratio = scored === 0 ? null : Number((matched / scored).toFixed(3))
  if (compare.alignmentRatio !== ratio) violations.push(`${label} ratio 与 matched/scored 不一致`)
  const regions = Array.isArray(compare.perRegion) ? compare.perRegion : []
  const names = new Set(regions.map((r) => r?.region))
  if (regions.length !== total || names.size !== total
    || regions.some((r) => typeof r?.flatRegion !== 'boolean' || typeof r?.match !== 'boolean')
    || regions.filter((r) => r?.flatRegion === true).length !== flat
    || regions.filter((r) => r?.flatRegion === false && r?.match === true).length !== matched) {
    violations.push(`${label} perRegion 与区域计数不一致`)
  }
  const controlRatio = p.controlAlignmentRatio
  const controlScored = p.controlRegionsScored
  const discriminating = ratioValue(ratio) && ratioValue(controlRatio) && controlRatio < ratio
    && Number.isInteger(controlScored) && controlScored > 0 && controlScored <= total && scored > 0
  const verdict = !discriminating ? 'invalid' : ratio >= COMPARE_THRESHOLD ? 'passed' : 'failed'
  if (p.verdict !== verdict) violations.push(`${label} verdict 与冻结阈值/阳性对照规则不一致`)
}

/** suite 配置给出期望分母；summary 不能通过删页或改映射缩小射程。 */
function validateEvidenceSummary(summary, { label, suite, summaryRel, manifest, indexById, renderById, getJson, checkImage, violations }) {
  const before = violations.length
  if (summary.schema !== suite.schema) violations.push(`${label}读数 schema 必须为 ${suite.schema}`)
  const timestamp = evidenceTime(summary, label, violations)
  const screens = Array.isArray(summary.screens) ? summary.screens : []
  if (screens.length !== suite.screens.length || screens.length === 0) {
    violations.push(`${label} screens 分母 ${screens.length} ≠ 期望 ${suite.screens.length}`)
  }
  const expected = new Map(suite.screens.map((s) => [s.id, s]))
  const seen = new Set()
  const readings = []
  const out = dirname(summaryRel)
  for (const p of screens) {
    const spec = expected.get(p?.id)
    const id = String(p?.id ?? '<unknown>')
    if (seen.has(id)) violations.push(`${label} id 重复：${id}`)
    seen.add(id)
    if (spec === undefined) { violations.push(`${label} 多出未登记屏：${id}`); continue }
    for (const key of ['screenId', 'appPage', 'appPageMatch']) {
      if (p[key] !== spec[key]) violations.push(`${label} ${id} ${key} 与 suite 映射不一致`)
    }
    const vp = manifest?.screens?.[p.screenId]
    if (!vp || p.viewport?.width !== vp.width || p.viewport?.height !== vp.height
      || p.viewport?.width !== spec.viewport.width || p.viewport?.height !== spec.viewport.height) {
      violations.push(`${label} ${id} viewport 与 manifest/suite 不一致`)
    }
    const expectedFiles = {
      baseline: posix.join(out, `baseline-${id}.png`),
      candidate: posix.join(out, `candidate-${id}.png`),
      control: spec.controlCandidateId
        ? posix.join(out, `candidate-${spec.controlCandidateId}.png`)
        : posix.join(out, suite.screens.some((s) => s.screenId === spec.controlScreenId)
          ? `baseline-${suite.screens.find((s) => s.screenId === spec.controlScreenId).id}.png`
          : `control-${spec.controlScreenId}.png`),
    }
    for (const side of ['baseline', 'candidate', 'control']) {
      if (p[side]?.file !== expectedFiles[side]) violations.push(`${label} ${id} ${side} 图片路径与 suite 不一致`)
      checkImage(p[side], p.viewport, `${label} ${id} ${side}`)
    }
    if ((p.control?.screenId ?? null) !== (spec.controlScreenId ?? null)
      || (p.control?.candidateId ?? null) !== (spec.controlCandidateId ?? null)) {
      violations.push(`${label} ${id} control 映射不一致`)
    }
    const source = indexById.get(p.screenId)
    const render = renderById.get(p.screenId)
    if (!source || p.baseline?.sourceSha256 !== source.rawSha256) violations.push(`${label} ${id} 基准源摘要已失效`)
    if (!render || p.baseline?.sha256 !== render.sha256) violations.push(`${label} ${id} 基准 PNG 与全量渲染摘要不一致`)
    if (spec.controlScreenId && p.control?.sha256 !== renderById.get(spec.controlScreenId)?.sha256) {
      violations.push(`${label} ${id} 对照 PNG 与全量渲染摘要不一致`)
    }
    if (p.compareFile !== posix.join(out, `compare-${id}.json`)) violations.push(`${label} ${id} compare 引用不一致`)
    const expectedExit = VERDICT_TO_EXIT[p.verdict]
    if (expectedExit === undefined || p.compareExitCode !== expectedExit) violations.push(`${label} ${id} compareExitCode 与 verdict 不一致`)
    const compare = getJson(p.compareFile, `${label} ${id} compare 输出`)
    if (compare !== null) compareContract(compare, p, `${label} ${id}`, violations)
    readings.push({ id, screenId: p.screenId, verdict: p.verdict, appPageMatch: p.appPageMatch, timestamp })
  }
  for (const id of expected.keys()) if (!seen.has(id)) violations.push(`${label} 缺少登记屏：${id}`)
  return violations.length === before ? readings : []
}

/** 校验 158 屏全量基准渲染读数与基线索引/manifest 对齐。 */
function validateBaselineRender(summary, { manifest, indexIds, screenList, violations }) {
  evidenceTime(summary, '全量基准渲染', violations)
  const indexById = new Map(screenList.map((s) => [s.screenId, s]))
  if (summary.schema !== BASELINE_RENDER_SCHEMA) {
    violations.push(`全量基准渲染读数 schema 必须为 ${BASELINE_RENDER_SCHEMA}（实际 ${String(summary.schema)}）`)
  }
  const entries = Array.isArray(summary.screens) ? summary.screens : []
  if (entries.length === 0) {
    violations.push('全量基准渲染读数 screens 为空——空射程不得判绿')
  }
  const expected = screenList.length
  if (summary.counts?.expected !== expected) {
    violations.push(`全量基准渲染读数 counts.expected=${String(summary.counts?.expected)} ≠ 屏数 ${expected}`)
  }
  if (summary.counts?.rendered !== expected) {
    violations.push(`全量基准渲染读数 counts.rendered=${String(summary.counts?.rendered)} ≠ 屏数 ${expected}`)
  }
  if (summary.counts?.failed !== 0) {
    violations.push(`全量基准渲染读数 counts.failed=${String(summary.counts?.failed)} 必须为 0`)
  }
  if (entries.length !== expected) {
    violations.push(`全量基准渲染读数 screens 长度 ${entries.length} ≠ 屏数 ${expected}`)
  }
  const seen = new Set()
  for (const e of entries) {
    const sid = e?.screenId
    if (typeof sid !== 'string' || !indexIds.has(sid)) {
      violations.push(`全量基准渲染读数含基线索引外的屏：${String(sid)}`)
      continue
    }
    if (seen.has(sid)) violations.push(`全量基准渲染读数屏重复：${sid}`)
    seen.add(sid)
    const manifestEntry = isPlainObject(manifest?.screens) ? manifest.screens[sid] : undefined
    if (manifestEntry !== undefined && (e.width !== manifestEntry.width || e.height !== manifestEntry.height)) {
      violations.push(
        `全量基准渲染屏 ${sid} 尺寸 (${String(e.width)}x${String(e.height)}) ≠ manifest (${String(manifestEntry.width)}x${String(manifestEntry.height)})`,
      )
    }
    if (e.sourceSha256 !== indexById.get(sid)?.rawSha256) violations.push(`全量基准渲染屏 ${sid} 的源摘要已失效`)
    if (e.error !== undefined) {
      violations.push(`全量基准渲染屏 ${sid} 记录失败：${String(e.error)}`)
    }
    if (typeof e.sha256 !== 'string' || !SHA256_RE.test(e.sha256)) {
      violations.push(`全量基准渲染屏 ${sid} 的 sha256 非法：${String(e.sha256)}`)
    }
    if (!Number.isInteger(e.pngBytes) || e.pngBytes <= 0) {
      violations.push(`全量基准渲染屏 ${sid} 的 pngBytes 非法：${String(e.pngBytes)}`)
    }
  }
  for (const sid of indexIds) {
    if (!seen.has(sid)) violations.push(`全量基准渲染读数缺少基线索引屏：${sid}`)
  }
}

/**
 * 校验 viewport manifest、基线索引状态桶、全量基准渲染读数、逐屏对比证据与 T-10 验收口径。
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
  const violations = []
  const suites = options.suites ?? SUITES
  const readBinary = options.readBinary ?? ((rel) => readFileSync(join(repoRoot, rel)))
  const checkImage = imageChecker(readBinary, violations)
  const pilotRel = options.pilotSummaryRelPath ?? PILOT_SUMMARY_REL_PATH

  const getJson = (rel, label) => {
    if (!safePath(rel)) {
      violations.push(`${label} 路径为空`)
      return null
    }
    const text = read(rel)
    if (typeof text !== 'string' || text === '') {
      violations.push(`${label} 读不到：${rel}`)
      return null
    }
    try {
      const value = JSON.parse(text)
      if (!isPlainObject(value)) throw new Error('JSON 根必须是对象')
      return value
    } catch (error) {
      violations.push(`${label} 不是合法 JSON（${rel}）：${error instanceof Error ? error.message : String(error)}`)
      return null
    }
  }

  // 0) 读入
  const index = getJson(BASELINE_INDEX_REL_PATH, '基线索引')
  const manifest = getJson(VIEWPORT_MANIFEST_REL_PATH, 'viewport manifest')
  const surface = getJson(SURFACE_CONTRACT_REL_PATH, '出货壳层契约')
  const appPagesExpected = suites.app13.screens.map((s) => s.appPage)
  if (!Array.isArray(surface?.sweepPages) || surface.sweepPages.length === 0
    || JSON.stringify(surface.sweepPages) !== JSON.stringify(appPagesExpected)) {
    violations.push('十三页 suite 与出货壳层 sweepPages 分母或顺序不一致')
  }
  const pilot = getJson(pilotRel, '视觉对比试点读数')
  const appPages = getJson(APP_PAGES_SUMMARY_REL_PATH, '十三页实机对比读数')
  const baselineRender = getJson(BASELINE_RENDER_SUMMARY_REL_PATH, '全量基准渲染读数')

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

  // 3) 全量基准渲染读数
  if (baselineRender !== null) {
    validateBaselineRender(baselineRender, { manifest, indexIds, screenList, violations })
  }

  // 4) 用完整 suite 集合校验落盘证据。最新非 exact 读数也会使旧 exact 验收失效。
  const indexById = new Map(screenList.map((s) => [s.screenId, s]))
  const renderById = new Map((Array.isArray(baselineRender?.screens) ? baselineRender.screens : []).map((s) => [s.screenId, s]))
  const common = { manifest, indexById, renderById, getJson, checkImage, violations }
  const pilotReadings = pilot === null ? [] : validateEvidenceSummary(pilot, {
    ...common, label: '试点', suite: suites.pilot, summaryRel: pilotRel,
  })
  const appReadings = appPages === null ? [] : validateEvidenceSummary(appPages, {
    ...common, label: '十三页', suite: suites.app13, summaryRel: APP_PAGES_SUMMARY_REL_PATH,
  })
  const latestReadings = new Map()
  for (const r of [...pilotReadings, ...appReadings]) {
    const prev = latestReadings.get(r.screenId)
    if (prev === undefined || r.timestamp >= prev.timestamp) latestReadings.set(r.screenId, r)
  }
  const qualifying = new Map([...latestReadings].filter(([, r]) => QUALIFYING_PAGE_MATCH.has(r.appPageMatch)))

  for (const s of screenList) {
    if (typeof s?.screenId !== 'string' || s.screenId === '') continue
    const sid = s.screenId
    const contract = isPlainObject(s.contract) ? s.contract : {}
    const status = contract.status
    if (!ALLOWED_STATUS.includes(status)) continue // 已在状态桶守恒处报过
    const latest = qualifying.get(sid)
    const latestVerdict = latest?.verdict ?? null
    const recordedVerdict = contract.verdict ?? null
    if (recordedVerdict !== latestVerdict) {
      violations.push(
        `屏 ${sid} 的 contract.verdict=${String(recordedVerdict)} ≠ 最近有效门禁读数 ${String(latestVerdict)}`,
      )
    }
    if (status === 'verified') {
      if (latest === undefined || latest.verdict !== 'passed') {
        violations.push(
          `屏 ${sid} 的 contract.status=verified 但缺少有效门禁读数 passed（page/approximate 读数不构成验收；最近有效读数：${latest === undefined ? '无' : `${String(latest.id)}=${String(latest.verdict)}`}）`,
        )
      }
    }
    if (status === 'waived') {
      const waiver = contract.waiver
      const ownerOk = isPlainObject(waiver) && typeof waiver.owner === 'string' && waiver.owner.trim() !== ''
      const reasonOk = isPlainObject(waiver) && typeof waiver.reason === 'string' && waiver.reason.trim() !== ''
      const decisionOk = safePath(waiver?.decisionRef) && typeof read(waiver.decisionRef) === 'string'
        && read(waiver.decisionRef).trim() !== ''
      if (!ownerOk || !reasonOk || !decisionOk) {
        violations.push(`屏 ${sid} 的 contract.status=waived 缺少 owner 签字：contract.waiver.owner/reason 必须非空且 decisionRef 必须指向已有决定记录`)
      }
    }

  }

  const passed = violations.length === 0
  const baselineCount = Array.isArray(baselineRender?.screens) ? baselineRender.screens.length : 0
  const pilotCount = Array.isArray(pilot?.screens) ? pilot.screens.length : 0
  const appCount = Array.isArray(appPages?.screens) ? appPages.screens.length : 0
  return {
    passed,
    violations,
    note: passed
      ? `HISTORICAL-DIGEST-ONLY（仅复核离线历史摘要，非实时截图回归）：viewport manifest 覆盖 ${screenList.length} 屏（与基线索引一致）；contract.status 状态桶守恒；全量基准渲染 ${baselineCount} 屏；试点证据 ${pilotCount} 屏与 compare 输出一致；十三页证据 ${appCount} 屏与 compare 输出一致；状态级验收读数覆盖 ${qualifying.size} 屏（verified ${actualStatus.verified} / waived ${actualStatus.waived}）`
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
