/** Wave WF-8B: Main-process normalizer & GUARD-1..5 validator for `sage.deliverable_view.v1` (0 B bundle). */
import type {
  DeliverableActionItem, DeliverableChartPoint, DeliverableChartSegment, DeliverableChartType,
  DeliverableDiffHunk, DeliverableEvidenceSource, DeliverableFileDownloadItem, DeliverableKpiItem,
  DeliverableTableCell, DeliverableTableColumn, DeliverableTone, DeliverableViewBlockV1, DeliverableViewNormalizedV1,
} from '../../domain/deliverable-view-types.js'
import { isRecord } from '../../base/record.js'
import { FORBIDDEN_SELLER_PAYLOAD_KEYS } from '../../domain/seller-sanitization-pipeline.js'
import { sanitizeSellerOutputText } from '../domain/seller-output-guard.js'

export const MAX_DELIVERABLE_VIEW_TEXT = 131_072
const ALLOWED_BLOCKS = new Set(['verdict_banner', 'kpi_strip', 'data_table', 'chart_spec', 'action_board', 'diff_panel', 'evidence_passport', 'file_downloads'])
const ALLOWED_CHARTS = new Set<DeliverableChartType>(['bar', 'waterfall', 'line', 'quadrant', 'stacked_bar'])
const ALLOWED_EXTS = new Set(['.xlsx', '.csv', '.pdf', '.md', '.txt', '.docx', '.json', '.png', '.jpg', '.jpeg', '.webp'])
const BLOCKED_EXT_RE = /\.(?:app|sh|command|dmg|pkg|scpt|exe|bat|cmd|msi)(?:$|[./\\?#])/i
const HOME_PATH_RE = /(?:^|[/\\])(?:Users|home)[/\\]/i
const ARRAY_IDX_RE = /^(?:0|[1-9][0-9]*)$/
const DECIMAL_STR_RE = /^[+-]?\d+(?:\.\d+)?$/
const FORBIDDEN_RE = /(?:<\s*\/?\s*(?:script|iframe|svg|img|linearGradient|radialGradient)\b|dangerouslySetInnerHTML|innerHTML|javascript:|(?:linear|radial|conic)-gradient\s*\(|[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff])/i
const PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const STRIP_ACTION_KEYS = new Set(['execute', 'write', 'endpoint', 'command', 'webhook', 'external_write'])
const DERIVED_BLOCKS = new Set(['kpi_strip', 'data_table', 'chart_spec', 'diff_panel'])
const INV01 = '本交付视图仅提供只读分析与规则核验结果，不等同于外部系统写入授权、自动财务过账或最终审计结论，请由人工复核确认。'
function getPtr(doc: unknown, ptr: unknown): unknown {
  if (typeof ptr !== 'string' || (ptr !== '' && !ptr.startsWith('/'))) return undefined
  let cur: unknown = doc
  for (const raw of ptr === '' ? [] : ptr.slice(1).split('/')) {
    const tok = raw.replaceAll('~1', '/').replaceAll('~0', '~')
    if (PROTO_KEYS.has(tok)) return undefined
    if (Array.isArray(cur) && ARRAY_IDX_RE.test(tok) && Number(tok) < cur.length) cur = cur[Number(tok)]
    else if (isRecord(cur) && Object.hasOwn(cur, tok)) cur = cur[tok]
    else return undefined
  }
  return cur
}
function str(raw: unknown, max = 4000): string {
  if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw)
  if (typeof raw === 'boolean') return raw ? '是' : '否'
  return typeof raw === 'string' ? sanitizeSellerOutputText(raw).replace(/\b(?:CREDITS|Credits)\b/g, 'credits').trim().slice(0, max) : ''
}
const opt = (raw: unknown, max = 600): string | undefined => str(raw, max) || undefined
const num = (raw: unknown): number | null => typeof raw === 'number' ? (Number.isFinite(raw) ? raw : null) : (typeof raw === 'string' && DECIMAL_STR_RE.test(raw.trim()) && Number.isFinite(Number(raw.trim())) ? Number(raw.trim()) : null)
const httpUrl = (raw: unknown): string | undefined => { if (typeof raw !== 'string' || /[\u0000-\u001f\s]/.test(raw.trim())) return undefined; try { const u = new URL(raw.trim()); return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : undefined } catch { return undefined } }
const safeExt = (p: string): string => { const d = p.lastIndexOf('.'); return d >= 0 ? p.slice(d).toLowerCase() : '' }
const safePath = (raw: unknown): string | undefined => { if (typeof raw !== 'string') return undefined; const t = raw.trim(); return t && !t.includes('\0') && !HOME_PATH_RE.test(t) && !BLOCKED_EXT_RE.test(t) && !t.split(/[/\\]+/).includes('..') && ALLOWED_EXTS.has(safeExt(t)) ? t : undefined }
const safeName = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null
  const norm = raw.replaceAll('\\', '/').trim(); if (!norm || norm.includes('\0') || BLOCKED_EXT_RE.test(norm)) return null
  const base = norm.split('/').filter((s) => s && s !== '.' && s !== '..').pop() ?? ''
  if (!base || BLOCKED_EXT_RE.test(base) || !ALLOWED_EXTS.has(safeExt(base))) return null
  const clean = str(base, 180).replace(/[\r\n]/g, ''); return clean && !BLOCKED_EXT_RE.test(clean) && !HOME_PATH_RE.test(clean) ? clean : null
}
function scan(node: unknown, depth = 0, key = ''): { readonly ok: true; readonly value: unknown } | { readonly ok: false } {
  if (depth > 16) return { ok: false }
  if (typeof node === 'string') {
    if (key === 'url') return { ok: true, value: httpUrl(node) }
    return FORBIDDEN_RE.test(node) ? { ok: false } : { ok: true, value: node }
  }
  if (Array.isArray(node)) { const out: unknown[] = []; for (const x of node) { const r = scan(x, depth + 1, key); if (!r.ok) return r; out.push(r.value) } return { ok: true, value: out } }
  if (!isRecord(node)) return { ok: true, value: node }
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(node)) {
    if (FORBIDDEN_RE.test(k)) return { ok: false }
    if (PROTO_KEYS.has(k) || FORBIDDEN_SELLER_PAYLOAD_KEYS.has(k) || k.startsWith('_internal_')) continue
    const r = scan(v, depth + 1, k); if (!r.ok) return r; if (r.value !== undefined) out[k] = r.value
  }
  return { ok: true, value: out }
}
const firstKey = (o: Record<string, unknown>, keys: readonly string[]): unknown => keys.find((k) => Object.hasOwn(o, k)) ? o[keys.find((k) => Object.hasOwn(o, k))!] : undefined
const pick = (o: Record<string, unknown>, keys: readonly string[], pk: string | undefined, data: unknown): unknown =>
  pk && typeof o[pk] === 'string' && data !== undefined ? getPtr(data, o[pk]) : firstKey(o, keys)
const rowVal = (o: Record<string, unknown>, keys: readonly string[], pk: unknown): unknown => (typeof pk === 'string' ? getPtr(o, pk) : firstKey(o, keys))
function toneOf(raw: unknown, verdict: string): DeliverableTone {
  const s = `${typeof raw === 'string' ? raw : ''} ${verdict}`.toLowerCase()
  if (/danger|error|fail|critical|high_risk|risk|异常|风险|失败/.test(s)) return 'danger'
  if (/warn|indeterminate|missing|partial|attention|缺|待|警告/.test(s)) return 'warning'
  return /success|ok|pass|healthy|balanced|clear|通过|正常|完成|闭合/.test(s) ? 'success' : 'neutral'
}
function normTable(blk: Record<string, unknown>, id: string, title: string, data: unknown): DeliverableViewBlockV1 | null {
  const rawCols = Array.isArray(blk.columns) ? blk.columns : null, rawRows = pick(blk, ['rows'], 'rows_pointer', data)
  if (!rawCols || !rawCols.length || rawCols.length > 20 || !Array.isArray(rawRows) || rawRows.length > 500) return null
  const ptrs: (string | undefined)[] = [], columns: DeliverableTableColumn[] = []
  for (let i = 0; i < rawCols.length; i += 1) {
    const c = rawCols[i]
    if (typeof c === 'string') { columns.push({ key: `c${i}`, label: str(c, 80) || `列${i + 1}` }); ptrs.push(undefined); continue }
    if (!isRecord(c)) return null
    const key = opt(c.col_key ?? c.key, 80) ?? `c${i}`, vk = String(c.value_kind ?? c.format ?? ''), numeric = c.numeric === true || /decimal|number|integer|currency|percent|ratio/.test(vk)
    const format = /percent/.test(vk) ? 'percent' : /currency/.test(vk) ? 'currency' : numeric ? 'number' : 'text', unit = opt(c.unit, 24)
    columns.push({ key, label: str(c.header_zh ?? c.label ?? key, 80), align: c.align === 'right' || numeric ? 'right' : 'left', numeric, format, ...(unit ? { unit } : {}) })
    ptrs.push(typeof c.cell_pointer === 'string' ? c.cell_pointer : undefined)
  }
  const rows: Readonly<Record<string, DeliverableTableCell>>[] = []
  for (const r of rawRows) {
    if (!Array.isArray(r) && !isRecord(r)) return null
    const out: Record<string, DeliverableTableCell> = {}
    columns.forEach((col, i) => {
      const v = Array.isArray(r) ? r[i] : (ptrs[i] !== undefined ? getPtr(r, ptrs[i]) : r[col.key])
      out[col.key] = v == null || v === '' ? null : (typeof v === 'number' && Number.isFinite(v) ? v : (opt(v, 400) ?? null))
    })
    rows.push(out)
  }
  const emptyText = opt(blk.empty_text_zh ?? blk.emptyText, 120)
  return { blockId: id, blockType: 'data_table', title, ...(emptyText ? { emptyText } : {}), columns, rows }
}
function normChart(blk: Record<string, unknown>, id: string, title: string, data: unknown): DeliverableViewBlockV1 | null {
  const ct = (blk.chart_type ?? blk.chartType) as DeliverableChartType
  if (!ALLOWED_CHARTS.has(ct) || blk.allow_gradients === true || blk.allowGradients === true) return null
  const raw = pick(blk, ['points', 'series', 'steps'], 'series_pointer', data)
  if (!Array.isArray(raw) || raw.length > 200) return null
  const unit = opt(pick(blk, ['unit', 'currency'], 'currency_pointer', data), 24), points: DeliverableChartPoint[] = []
  for (const item of raw) {
    if (!isRecord(item)) return null
    const val = num(typeof blk.y_field_pointer === 'string' ? getPtr(item, blk.y_field_pointer) : (item.value ?? item.y ?? item.delta ?? item.amount))
    const segments: DeliverableChartSegment[] = []
    if (Array.isArray(item.segments)) {
      for (const seg of item.segments) {
        const sv = isRecord(seg) ? num(seg.value) : null; if (!isRecord(seg) || sv === null) return null
        segments.push({ key: opt(seg.key, 40) ?? String(segments.length), label: str(seg.label ?? seg.key, 60), value: sv })
      }
    }
    if (val === null && !(ct === 'stacked_bar' && segments.length > 0)) return null
    const rk = rowVal(item, ['kind'], blk.kind_field_pointer), kind = rk === 'start' || rk === 'delta' || rk === 'total' ? rk : undefined
    const xNum = item.x !== undefined ? num(item.x) : null, yNum = item.y !== undefined ? num(item.y) : null
    if (ct === 'quadrant' && (xNum === null || yNum === null)) return null
    const note = opt(item.note, 200)
    points.push({ label: str(rowVal(item, ['label', 'name', 'x'], blk.x_field_pointer), 80) || `#${points.length + 1}`, value: val ?? segments.reduce((s, a) => s + a.value, 0), ...(xNum !== null ? { x: xNum } : {}), ...(yNum !== null ? { y: yNum } : {}), ...(kind ? { kind } : {}), ...(note ? { note } : {}), ...(segments.length ? { segments } : {}) })
  }
  const skRaw = blk.seriesKeys ?? blk.series_keys, xLabel = opt(blk.xLabel ?? blk.x_label, 40), yLabel = opt(blk.yLabel ?? blk.y_label, 40)
  const seriesKeys = Array.isArray(skRaw) ? skRaw.filter(isRecord).map((s, i) => ({ key: opt(s.key, 40) ?? String(i), label: str(s.label ?? s.key, 60) })) : undefined
  return { blockId: id, blockType: 'chart_spec', title, chartType: ct, ...(unit ? { unit } : {}), ...(xLabel ? { xLabel } : {}), ...(yLabel ? { yLabel } : {}), ...(seriesKeys?.length ? { seriesKeys } : {}), points }
}
function normPassport(blk: Record<string, unknown>, id: string, title: string, data: unknown, gap?: string): DeliverableViewBlockV1 {
  const list = (v: unknown): string[] => Array.isArray(v) ? v.map((x) => str(x, 600)).filter(Boolean).slice(0, 24) : (opt(v, 600) ? [str(v, 600)] : [])
  const sources: DeliverableEvidenceSource[] = (Array.isArray(blk.sources) ? blk.sources : []).map((s) => {
    if (typeof s === 'string') return { label: str(s, 200) }
    if (!isRecord(s)) return null
    const url = httpUrl(s.url); return { label: str(s.label ?? s.title ?? s.name ?? '参考来源', 200), ...(url ? { url } : {}) }
  }).filter((s): s is DeliverableEvidenceSource => s !== null && s.label !== '')
  const sampleSize = opt(pick(blk, ['sampleSize', 'sample_size_summary'], 'sample_size_pointer', data), 240), periodWindow = opt(pick(blk, ['periodWindow', 'period_window'], 'period_window_pointer', data), 160)
  const methodology = opt(pick(blk, ['methodology', 'methodology_zh'], 'methodology_pointer', data), 600), dataCompleteness = opt(pick(blk, ['dataCompleteness', 'data_completeness_zh'], 'data_completeness_pointer', data), 600)
  const abstentionBoundaries = opt(pick(blk, ['abstentionBoundaries', 'abstention_boundaries_zh'], 'abstention_boundaries_pointer', data), 600), contentDigest = opt(pick(blk, ['contentDigest', 'input_snapshot_sha256'], 'content_digest_pointer', data), 128)
  return {
    blockId: id, blockType: 'evidence_passport', title, dismissible: false,
    verifiedFacts: [...list(blk.verifiedFacts ?? blk.verified_facts), ...(sampleSize ? [`样本范围：${sampleSize}`] : []), ...(periodWindow ? [`核算周期：${periodWindow}`] : [])],
    assumptionsAndBoundaries: [...list(blk.assumptionsAndBoundaries ?? blk.assumptions_and_boundaries), ...(methodology ? [`核算方法：${methodology}`] : []), ...(abstentionBoundaries ? [`边界声明：${abstentionBoundaries}`] : [])],
    missingDataNotes: [...list(blk.missingDataNotes ?? blk.missing_data_notes), ...(sources.length === 0 ? [gap ?? '未提供外部证据来源，已保留只读核验边界声明。'] : [])],
    ...(sampleSize ? { sampleSize } : {}), ...(periodWindow ? { periodWindow } : {}), ...(methodology ? { methodology } : {}), ...(dataCompleteness ? { dataCompleteness } : {}), ...(abstentionBoundaries ? { abstentionBoundaries } : {}), ...(contentDigest ? { contentDigest } : {}),
    nonEquivalenceStatement: opt(blk.nonEquivalenceStatement ?? blk.non_equivalence_statement_zh, 600) ?? INV01, sources,
  }
}

export function normalizeDeliverableView(input: unknown): DeliverableViewNormalizedV1 | null {
  if (!isRecord(input)) return null
  const rawRoot = isRecord(input.view_template) ? input.view_template as Record<string, unknown> : input
  if ((rawRoot.schema ?? rawRoot.schema_version) !== 'sage.deliverable_view.v1') return null
  if (rawRoot.external_write_authorized === true || rawRoot.auto_create_matter_allowed === true) return null
  if (rawRoot.action_ceiling !== undefined && rawRoot.action_ceiling !== 'WR-L0' && rawRoot.action_ceiling !== 'WR-L1') return null
  const scanned = scan({ root: rawRoot, data: input.data }); if (!scanned.ok) return null
  const { root, data } = scanned.value as { readonly root: Record<string, unknown>; readonly data: unknown }
  const rawBlocks = root.blocks; if (!Array.isArray(rawBlocks) || !rawBlocks.length || rawBlocks.length > 24) return null
  const fb = isRecord(root.indeterminate_fallback) ? root.indeterminate_fallback : undefined
  const verdict = str(data !== undefined ? (getPtr(data, fb?.when_verdict_pointer ?? '/verdict') ?? root.verdict) : root.verdict, 120)
  const indeterminate = verdict === 'INDETERMINATE_MISSING_INPUT' || root.indeterminate === true
  const mfSrc = data !== undefined ? (getPtr(data, fb?.missing_fields_pointer ?? '/missing_fields') ?? root.missingFields ?? root.missing_fields) : (root.missingFields ?? root.missing_fields)
  const missingFields = (Array.isArray(mfSrc) ? mfSrc : []).map((x) => str(x, 120)).filter(Boolean).slice(0, 32)
  const suppressDerived = indeterminate && fb?.suppress_derived_numeric_blocks !== false
  const blocks: DeliverableViewBlockV1[] = []; let hasPassport = false
  for (let i = 0; i < rawBlocks.length; i += 1) {
    const blk = rawBlocks[i]; if (!isRecord(blk)) return null
    const bt = String(blk.block_type ?? blk.type ?? ''); if (!ALLOWED_BLOCKS.has(bt)) return null
    if (suppressDerived && DERIVED_BLOCKS.has(bt)) continue
    const id = opt(blk.block_id ?? blk.blockId, 80) ?? `${bt}_${i}`, title = str(blk.title_zh ?? blk.title ?? bt, 120)
    if (bt === 'verdict_banner') {
      const bv = str(pick(blk, ['verdict'], 'verdict_pointer', data) ?? verdict, 120), sev = opt(pick(blk, ['severity', 'severity_grade'], 'severity_pointer', data), 40)
      const badges = (Array.isArray(blk.badges) ? blk.badges : [sev, indeterminate ? '已触发拒答保护' : undefined]).map((b) => opt(b, 32)).filter((x): x is string => !!x).slice(0, 3)
      const neBanner = opt(blk.non_equivalence_banner_zh ?? blk.nonEquivalenceBanner, 400)
      blocks.push({ blockId: id, blockType: 'verdict_banner', title, verdict: bv || (indeterminate ? 'INDETERMINATE_MISSING_INPUT' : 'READ_ONLY'), headline: str(pick(blk, ['headline', 'summary'], 'headline_pointer', data) ?? root.summary ?? '', 600), tone: toneOf(pick(blk, ['tone', 'status_tone'], 'status_tone_pointer', data), bv), ...(sev ? { severity: sev } : {}), badges, ...(indeterminate ? { indeterminate: true, missingFields } : {}), ...(neBanner ? { nonEquivalenceBanner: neBanner } : {}) })
    } else if (bt === 'kpi_strip') {
      const items: DeliverableKpiItem[] = (Array.isArray(blk.items) ? blk.items.slice(0, 24) : []).filter(isRecord).map((it, j) => {
        const rv = pick(it, ['value'], 'value_pointer', data), missing = it.state === 'missing' || rv == null || (typeof rv === 'string' && rv.trim() === '')
        const formatKind = opt(it.format_kind ?? it.formatKind, 40), unit = opt(pick(it, ['unit', 'currency'], 'currency_pointer', data) ?? (formatKind === 'percent_decimal' ? '%' : undefined), 24)
        const delta = opt(pick(it, ['delta'], 'delta_pointer', data), 80), provenanceKind = opt(it.provenance_kind ?? it.provenanceKind, 40)
        return { kpiId: opt(it.kpi_id ?? it.kpiId, 80) ?? `kpi_${j}`, label: str(it.label_zh ?? it.label ?? '', 80), state: missing ? 'missing' : 'value', value: missing ? null : str(rv, 80), ...(unit ? { unit } : {}), ...(delta ? { delta } : {}), ...(formatKind ? { formatKind } : {}), ...(provenanceKind ? { provenanceKind } : {}) }
      })
      blocks.push({ blockId: id, blockType: 'kpi_strip', title, items })
    } else if (bt === 'data_table') { const tb = normTable(blk, id, title, data); if (!tb) return null; blocks.push(tb)
    } else if (bt === 'chart_spec') { const ch = normChart(blk, id, title, data); if (!ch) return null; blocks.push(ch)
    } else if (bt === 'action_board') {
      if (blk.external_write_buttons_allowed === true || blk.external_write_authorized === true || (blk.action_mode !== undefined && blk.action_mode !== 'read_only_advisory' && blk.action_mode !== 'readonly')) return null
      const rawActs = pick(blk, ['items', 'actions'], 'actions_pointer', data)
      const items: DeliverableActionItem[] = (Array.isArray(rawActs) ? rawActs.slice(0, 64) : []).filter(isRecord).map((a, j) => {
        const clean: Record<string, unknown> = {}; for (const [k, v] of Object.entries(a)) if (!STRIP_ACTION_KEYS.has(k.toLowerCase())) clean[k] = v
        const priority = opt(rowVal(clean, ['priority'], blk.priority_field_pointer), 24), ownerRole = opt(rowVal(clean, ['ownerRole', 'owner_role_zh'], blk.owner_role_field_pointer), 60)
        const impact = opt(rowVal(clean, ['impact', 'expected_impact_base'], blk.impact_field_pointer), 80), suggestPrompt = opt(clean.suggestPrompt ?? clean.suggest_prompt, 400)
        return { id: opt(clean.id ?? clean.action_id, 60) ?? `act_${j}`, ...(priority ? { priority } : {}), summary: str(rowVal(clean, ['summary', 'summary_zh', 'label'], blk.summary_field_pointer), 600), ...(ownerRole ? { ownerRole } : {}), ...(impact ? { impact } : {}), ...(suggestPrompt ? { suggestPrompt } : {}) }
      }).filter((it) => it.summary !== '')
      blocks.push({ blockId: id, blockType: 'action_board', title, mode: 'readonly', items })
    } else if (bt === 'diff_panel') {
      const rawH = pick(blk, ['hunks', 'pairs'], 'pairs_pointer', data); if (!Array.isArray(rawH) || rawH.length > 120) return null
      const hunks: DeliverableDiffHunk[] = []
      for (const h of rawH) {
        if (!isRecord(h)) return null
        const lv = rowVal(h, ['left', 'old', 'before', 'left_amount'], blk.left_value_pointer), rv = rowVal(h, ['right', 'new', 'after', 'right_amount'], blk.right_value_pointer)
        if ((typeof lv === 'string' && lv.length > 4000) || (typeof rv === 'string' && rv.length > 4000)) return null
        const delta = opt(rowVal(h, ['delta', 'delta_amount'], blk.delta_value_pointer), 120)
        hunks.push({ label: str(rowVal(h, ['label', 'pair_label_zh', 'title'], blk.label_field_pointer), 160), left: str(lv, 4000), right: str(rv, 4000), ...(delta ? { delta } : {}) })
      }
      const leftLabel = opt(blk.leftLabel ?? blk.left_label_zh, 60), rightLabel = opt(blk.rightLabel ?? blk.right_label_zh, 60)
      blocks.push({ blockId: id, blockType: 'diff_panel', title, ...(leftLabel ? { leftLabel } : {}), ...(rightLabel ? { rightLabel } : {}), hunks })
    } else if (bt === 'evidence_passport') { hasPassport = true; blocks.push(normPassport(blk, id, title, data))
    } else if (bt === 'file_downloads') {
      const rawF = (blk.items ?? blk.artifacts ?? blk.files), items: DeliverableFileDownloadItem[] = []
      for (let j = 0; j < (Array.isArray(rawF) ? Math.min(rawF.length, 32) : 0); j += 1) {
        const f = (rawF as unknown[])[j]; if (!isRecord(f)) continue
        const rp = f.filePath ?? f.file_path ?? f.path
        if ((typeof rp === 'string' && BLOCKED_EXT_RE.test(rp)) || (typeof f.url === 'string' && BLOCKED_EXT_RE.test(f.url))) continue
        const filename = safeName(typeof f.filename_pointer === 'string' && data !== undefined ? getPtr(data, f.filename_pointer) : (f.filename ?? f.name ?? rp))
        if (!filename) continue
        const format = opt(f.format, 16)?.toLowerCase() || safeExt(filename).slice(1)
        const kind = opt(f.kind ?? f.deliverable_kind, 32), filePath = safePath(rp), url = httpUrl(f.url), sizeLabel = opt(f.sizeLabel ?? f.size_label, 32)
        items.push({ id: opt(f.id ?? f.artifact_id, 80) ?? `file_${j}`, label: str(f.label_zh ?? f.label ?? filename, 120), filename, format, ...(kind ? { kind } : {}), ...(filePath ? { filePath } : {}), ...(url ? { url } : {}), ...(sizeLabel ? { sizeLabel } : {}) })
      }
      blocks.push({ blockId: id, blockType: 'file_downloads', title, items })
    }
  }
  if (!hasPassport) blocks.push(normPassport({}, 'auto_evidence_passport', '证据护照与边界声明', data, '未附带证据护照，已自动补齐只读核验边界与缺口声明。'))
  const notices = isRecord(root.constitutional_notices) ? root.constitutional_notices : undefined
  const workflowSlug = opt(root.workflowSlug ?? root.workflow_slug, 80), summary = opt(root.summary ?? root.summary_zh, 400)
  return {
    schema: 'sage.deliverable_view.v1', ...(workflowSlug ? { workflowSlug } : {}), title: str(root.title_zh ?? root.title ?? '只读交付视图', 160),
    ...(summary ? { summary } : {}), ...(verdict ? { verdict } : {}), tone: toneOf(root.tone, verdict),
    actionCeiling: root.action_ceiling === 'WR-L0' ? 'WR-L0' : 'WR-L1', externalWriteAuthorized: false, autoCreateMatterAllowed: false,
    indeterminate, missingFields, nonEquivalenceNotice: opt(notices?.non_equivalence_banner_zh ?? root.nonEquivalenceNotice, 600) ?? INV01, blocks,
  }
}
