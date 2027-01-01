import { createElement as h, useState, type ReactNode } from 'react'
import type { DeliverableChartSpecBlock, DeliverableDiffPanelBlock, DeliverableEvidencePassportBlock, DeliverableFileDownloadsBlock } from '../../../../../domain/deliverable-view-types.js'
import { SegmentedControl } from '../../ui/segmented-control.js'
import { MultimodalDataTable } from '../multimodal/multimodal-table.js'
import { triggerD97NativeFileAction } from '../stage/office-preview-adapter.js'

const D = [1, 2, 3, 4, 5, 6].map((n) => `var(--sage-d${n})`), M = 'var(--sage-muted)', G = 'var(--sage-divider-hairline)'
const BAD = /\.(?:app|sh|command|dmg|pkg|scpt|exe|bat|cmd|msi)(?:$|[./\\?#])/i, HOME = /(?:^|[/\\])(?:Users|home)[/\\]/i
export const el = (t: string, c: string, ...k: ReactNode[]) => h(t, { className: c }, ...k)
export const ce = h
export const nt = (c: ReactNode, k?: string | number) => h('p', { key: k, className: 'dv-note' }, c)
export const bg = (c: ReactNode, k?: string | number, tone?: string) => h('span', { key: k, className: 'sage-tone-badge', ...(tone ? { 'data-tone': tone } : {}) }, c)
export const tb = (label: string, onClick: () => void, k?: string) => h('button', { key: k, type: 'button', className: 'text-button', onClick }, label)
export const dvCard = (k: string | null, bt: string, aria: string, ...kids: ReactNode[]) => h('section', { key: k, className: bt === 'evidence_passport' ? 'mm-chart-card dv-pass' : 'mm-chart-card', 'data-block-type': bt, 'aria-label': aria, ...(bt === 'evidence_passport' ? { 'data-inv01-unhideable': 'true' } : {}), ...(bt === 'action_board' ? { 'data-mode': 'readonly' } : {}) }, ...kids)
const extA = (href: string, label: string, cls?: string) => h('a', { href, target: '_blank', rel: 'noopener noreferrer', className: cls }, label)
const ln = (k: string, x1: number, y1: number, x2: number, y2: number, s: string, d?: string) => h('line', { key: k, x1, y1, x2, y2, stroke: s, strokeDasharray: d })
const tx = (x: number, y: number, c: ReactNode, f = M, a = 'middle') => h('text', { x, y, textAnchor: a, fill: f, fontSize: 10 }, c)
const svg = (label: string, ...kids: ReactNode[]) => h('svg', { className: 'mm-chart-svg', role: 'img', 'aria-label': label, viewBox: '0 0 440 190' }, ...kids)

function chartSvg(b: DeliverableChartSpecBlock): ReactNode {
  const L = 44, T = 18, W = 380, P = 138, pts = b.points, ct = b.chartType, n = pts.length
  if (!n) return nt('无数据')
  if (ct === 'quadrant') {
    const xs = pts.map((p) => p.x ?? 0), ys = pts.map((p) => p.y ?? 0), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
    const sx = (v: number) => L + W * (v - x0) / (x1 - x0 || 1), sy = (v: number) => T + P * (1 - (v - y0) / (y1 - y0 || 1)), mx = sx((x0 + x1) / 2), my = sy((y0 + y1) / 2)
    return svg(b.title, h('rect', { key: 'f', x: L, y: T, width: W, height: P, fill: 'none', stroke: G }), ln('x', mx, T, mx, T + P, M, '3 3'), ln('y', L, my, L + W, my, M, '3 3'),
      pts.map((p, i) => { const x = sx(p.x ?? 0), y = sy(p.y ?? 0); return h('g', { key: i }, h('circle', { cx: x, cy: y, r: 5, fill: D[i % 6] }), tx(x, y - 8, p.label, 'var(--sage-ink)')) }))
  }
  let lo = 0, hi = 0, a = 0
  const bs = pts.map((p, i) => { const k = ct === 'waterfall' ? (p.kind ?? (i ? 'delta' : 'start')) : '', st = k === 'delta' ? a : 0, en = k === 'total' ? p.value : k === 'delta' ? st + p.value : (ct === 'stacked_bar' && p.segments ? p.segments.reduce((s, q) => s + q.value, 0) : p.value); a = en; lo = Math.min(lo, st, en); hi = Math.max(hi, st, en); return [p, st, en, k] as const })
  if (hi === lo) hi++
  const sy = (v: number) => T + P * (1 - (v - lo) / (hi - lo)), sl = W / n, bw = Math.min(44, Math.max(12, sl * .56)), px = (i: number) => n < 2 ? L + W / 2 : L + W * i / (n - 1)
  const fm = (v: number) => (Number.isInteger(v) ? v : v.toFixed(2)) + (b.unit === '%' ? '%' : b.unit ? ' ' + b.unit : '')
  return svg(b.title, [lo, (lo + hi) / 2, hi].map((v, i) => h('g', { key: 'g' + i }, ln('l', L, sy(v), L + W, sy(v), G), tx(L - 6, sy(v) + 4, fm(v), M, 'end'))),
    ct === 'line' ? [h('path', { key: 'lp', fill: 'none', stroke: D[0], strokeWidth: 2, d: pts.map((p, i) => (i ? 'L' : 'M') + px(i).toFixed(1) + ' ' + sy(p.value).toFixed(1)).join(' ') }), pts.map((p, i) => h('g', { key: i }, h('circle', { cx: px(i), cy: sy(p.value), r: 3.5, fill: D[0] }), tx(px(i), 178, p.label)))]
      : bs.map(([p, st, en, k], i) => { const cx = L + sl * i + sl / 2; if (ct === 'stacked_bar' && p.segments?.length) { let c = 0; return h('g', { key: i }, p.segments.map((s, j) => { const s0 = c; c += s.value; const y = sy(Math.max(s0, c)); return h('rect', { key: s.key, x: cx - bw / 2, y, width: bw, height: Math.max(2, sy(Math.min(s0, c)) - y), fill: D[j % 6] }) }), tx(cx, 178, p.label)) } const y = sy(Math.max(st, en)); return h('g', { key: i }, h('rect', { x: cx - bw / 2, y, width: bw, height: Math.max(2, sy(Math.min(st, en)) - y), rx: 3, fill: D[ct === 'waterfall' ? (k === 'total' ? 2 : k === 'start' ? 0 : p.value < 0 ? 4 : 1) : i % 6] }), tx(cx, 178, p.label)) }))
}

export function DeliverableChartBlock({ b }: { readonly b: DeliverableChartSpecBlock }): ReactNode {
  const [m, setM] = useState<'chart' | 'table'>('chart')
  const cols = b.chartType === 'quadrant' ? [{ key: 'label', label: '项' }, { key: 'x', label: b.xLabel ?? 'X', numeric: true }, { key: 'y', label: b.yLabel ?? 'Y', numeric: true }] : [{ key: 'label', label: '维度' }, { key: 'value', label: '数值', numeric: true, unit: b.unit }]
  return h('section', { className: 'mm-chart-card', 'data-block-type': 'chart_spec', 'data-chart-type': b.chartType, 'aria-label': b.title },
    el('div', 'mm-chart-head', h('strong', null, b.title), h(SegmentedControl, { options: [{ value: 'chart', label: '图表' }, { value: 'table', label: '数据表' }], value: m, onChange: (v) => setM(v as 'chart' | 'table'), label: b.title, roleMode: 'tablist' })),
    m === 'chart' ? chartSvg(b) : h(MultimodalDataTable, { inStage: true, data: { columns: cols, rows: b.points.map((p) => ({ label: p.label, value: p.value, x: p.x ?? null, y: p.y ?? null })) } }),
    b.chartType === 'stacked_bar' && b.seriesKeys?.length ? el('div', 'mm-inline-row', ...b.seriesKeys.map((s, i) => h('span', { key: s.key, className: 'dv-note' }, h('i', { className: 'dv-dot', style: { background: D[i % 6] } }), s.label))) : null)
}
export const DeliverableDiffBlock = ({ b }: { readonly b: DeliverableDiffPanelBlock }): ReactNode =>
  dvCard(null, 'diff_panel', b.title, h('strong', null, b.title), ...b.hunks.map((d, i) => h('div', { key: i, className: 'det-calc-supplement-s3 content-review-diff' }, el('div', 'mm-chart-head', h('span', null, d.label), d.delta ? bg(d.delta) : null), el('div', 'content-review-diff-del', (b.leftLabel ?? '基准') + '：' + d.left), el('div', 'content-review-diff-add', (b.rightLabel ?? '对照') + '：' + d.right))))
export const DeliverableEvidencePassport = ({ b }: { readonly b: DeliverableEvidencePassportBlock }): ReactNode =>
  dvCard(null, 'evidence_passport', b.title, el('div', 'mm-chart-head', h('strong', null, b.title), bg('不可隐藏')),
    el('div', 'dv-sum-kpis',
      el('div', 'dv-root', h('strong', null, '已核验事实'), ...(b.verifiedFacts.length ? b.verifiedFacts.map((f, i) => nt(f, i)) : [nt('无')]), ...b.sources.map((s, i) => nt(s.url ? extA(s.url, s.label) : s.label, 's' + i))),
      el('div', 'dv-root', h('strong', null, '假设与边界'), ...b.assumptionsAndBoundaries.map((a, i) => nt(a, i)), ...b.missingDataNotes.map((m, i) => nt(m, 'm' + i)), nt(b.nonEquivalenceStatement))),
    b.contentDigest ? nt('摘要 ' + b.contentDigest.slice(0, 24)) : null)
export function DeliverableFileDownloads({ b }: { readonly b: DeliverableFileDownloadsBlock }): ReactNode {
  const [n, setN] = useState(''), items = b.items.filter((x) => !BAD.test(x.filename) && (!x.filePath || (!BAD.test(x.filePath) && !HOME.test(x.filePath))))
  const act = (op: 'reveal' | 'open', p: string) => BAD.test(p) || HOME.test(p) ? setN('已拦截') : void triggerD97NativeFileAction(op, p).then((r) => setN(r.ok ? '已执行' : (r.error ?? '失败')))
  return dvCard(null, 'file_downloads', b.title, h('strong', null, b.title),
    !items.length ? nt('无文件') : h('ul', { className: 'dv-acts' }, items.map((x) => h('li', { key: x.id, className: 'mm-chart-head det-calc-supplement-s3' }, h('span', null, h('strong', null, x.label), el('span', 'dv-note', ' · ' + x.filename)), el('span', 'mm-inline-row', x.filePath ? [tb('定位', () => act('reveal', x.filePath!), 'r'), tb('打开', () => act('open', x.filePath!), 'o')] : x.url ? extA(x.url, '下载', 'text-button') : bg(x.format.toUpperCase()))))),
    n ? h('p', { className: 'dv-note', role: 'status' }, n) : null)
}
