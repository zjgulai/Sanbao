import { createElement as h, useState, type ReactNode } from 'react'
import { SegmentedControl } from '../../ui/segmented-control.js'
import { dispatchMultimodalStage, MultimodalDataTable } from './multimodal-table.js'
export interface MultimodalLinePoint { readonly label: string; readonly value: number; readonly note?: string }
export interface MultimodalWaterfallStep { readonly label: string; readonly delta: number; readonly kind?: 'start' | 'delta' | 'total'; readonly colorVar?: string }
export type MultimodalChartData =
  | { readonly kind: 'line'; readonly title: string; readonly subtitle?: string; readonly unit?: string; readonly colorVar?: string; readonly points: readonly MultimodalLinePoint[] }
  | { readonly kind: 'waterfall'; readonly title: string; readonly subtitle?: string; readonly unit?: string; readonly steps: readonly MultimodalWaterfallStep[] }
const sv = (k: string) => `var(--sage-${k})`
const fmt = (v: number, u?: string, sg = 0) => { const a = Math.abs(v), n = Number.isInteger(a) ? a : a.toFixed(2); return (sg && v > 0 ? '+' : v < 0 ? '-' : '') + (u === '%' ? n + '%' : (u ?? '') + n) }
const ln = (x1: number, y1: number, x2: number, y2: number, s: string, d?: string) => h('line', { x1, y1, x2, y2, stroke: sv(s), strokeDasharray: d })
const tx = (x: number, y: number, c: ReactNode, f = 'muted', a = 'middle') => h('text', { x, y, textAnchor: a, fill: sv(f), fontSize: 10 }, c)
const cr = (cx: number, cy: number, r: number, f: string, s?: string) => h('circle', { cx, cy, r, fill: f, stroke: s, strokeWidth: 2 })
const cl = (t: string, c: string, ...k: ReactNode[]) => h(t, { className: c }, ...k)
export function MultimodalChartCard({ data, inStage = false }: { readonly data: MultimodalChartData; readonly inStage?: boolean }): ReactNode {
  const [view, setView] = useState<'chart' | 'table'>('chart'), [act, setAct] = useState<number | null>(null)
  const u = data.unit, isL = data.kind === 'line', H = isL ? 180 : 190, pH = H - (isL ? 48 : 54)
  let lo = 0, hi = 0, acc = 0, inner: ReactNode, tip: ReactNode = null, rows: Record<string, string | number>[], onKey: ((e: React.KeyboardEvent) => void) | undefined
  const y = (v: number) => 20 + pH * (1 - (v - lo) / (hi - lo || 1))
  const gr = () => [lo, (lo + hi) / 2, hi].map((v, i) => h('g', { key: i }, ln(44, y(v), 426, y(v), 'divider-hairline'), tx(38, y(v) + 4, fmt(v, u), 'muted', 'end')))
  if (isL) {
    const ps = data.points, n = ps.length, vs = ps.map(p => p.value), c = data.colorVar ?? sv('d1'), r0 = n ? Math.min(...vs) : 0, r1 = n ? Math.max(...vs) : 100, sp = (r1 - r0 || 1) * .12
    lo = Math.max(0, r0 - sp); hi = r1 + sp
    const pts = ps.map((p, i) => [n < 2 ? 235 : 44 + 382 * i / (n - 1), y(p.value), p] as const), a = act !== null ? pts[act] : 0
    rows = ps.map(p => ({ a: p.label, b: p.value, c: p.note ?? '—' }))
    onKey = e => { const k = e.key; if (n && /Arrow(Right|Left)|Escape/.test(k)) { e.preventDefault(); setAct(k === 'Escape' ? null : k[5] === 'R' ? Math.min(n - 1, (act ?? -1) + 1) : Math.max(0, (act ?? n) - 1)) } }
    inner = [gr(), a && ln(a[0], 20, a[0], 20 + pH, 'muted', '3 3'), n > 0 && h('path', { d: pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' '), fill: 'none', stroke: c, strokeWidth: 2 }),
      pts.map(([px, py, p], i) => h('g', { key: i, onMouseEnter: () => setAct(i), onFocus: () => setAct(i) }, cr(px, py, 10, 'transparent'), cr(px, py, act === i ? 5 : 3.5, act === i ? c : sv('surface'), c), tx(px, H - 8, p.label)))]
    if (a) tip = h('div', { className: 'mm-chart-tooltip', role: 'status', style: { top: 6, left: Math.min(82, Math.max(12, Math.round(a[0] / 4.4))) + '%', transform: 'translateX(-50%)' } }, h('strong', null, a[2].label), ` · ${fmt(a[2].value, u)}${a[2].note ? ' · ' + a[2].note : ''}`)
  } else {
    const bs = data.steps.map((s, i) => { const k = s.kind ?? (i ? 'delta' : 'start'), st = k === 'delta' ? acc : 0, en = k === 'total' ? s.delta : st + s.delta; acc = en; lo = Math.min(lo, st, en); hi = Math.max(hi, st, en); return [s, k, st, en, s.colorVar ?? sv(k === 'total' ? 'success' : k === 'start' ? 'd1' : s.delta < 0 ? 'brand' : 'd' + (i % 5 + 2))] as const }), sl = bs.length ? 382 / bs.length : 382, bw = Math.min(44, Math.max(16, sl * .56))
    rows = bs.map(([s, , , en]) => ({ a: s.label, b: s.delta, c: +en.toFixed(2) }))
    inner = [gr(), ln(44, y(0), 426, y(0), 'divider'), bs.map(([s, k, st, en, c], i) => { const cx = 44 + sl * i + sl / 2, by = y(Math.max(st, en)), ey = y(en); return h('g', { key: i }, bs[i + 1]?.[1] === 'delta' && ln(cx + bw / 2, ey, cx + sl - bw / 2, ey, 'muted', '2 2'), h('rect', { x: cx - bw / 2, y: by, width: bw, height: Math.max(2, y(Math.min(st, en)) - by), rx: 3, fill: c }), tx(cx, Math.max(12, by - 5), fmt(s.delta, u, +(k === 'delta')), 'ink'), tx(cx, H - 12, s.label)) })]
  }
  const svg = h('svg', { className: 'mm-chart-svg', role: 'img', 'aria-label': isL ? '趋势折线图' : '成本拆解瀑布图', viewBox: `0 0 440 ${H}`, tabIndex: isL ? 0 : undefined, onMouseLeave: isL ? () => setAct(null) : undefined, onKeyDown: onKey }, ...(inner as ReactNode[]))
  const num = { numeric: true, format: (u === '%' ? 'percent' : 'number') as 'percent' | 'number', unit: u === '%' ? undefined : u }
  return h('div', { className: 'mm-chart-card', 'data-chart-kind': data.kind },
    cl('div', 'mm-chart-head', cl('div', 'artifact-trigger-main', cl('strong', 'artifact-trigger-title', data.title), data.subtitle && cl('span', 'artifact-trigger-summary', data.subtitle)),
      h(SegmentedControl, { options: [{ value: 'chart', label: '图表' }, { value: 'table', label: '底层数据表' }], value: view, onChange: v => setView(v as 'chart' | 'table'), label: data.title + '视图切换', roleMode: 'tablist' }),
      !inStage && h('button', { type: 'button', className: 'artifact-trigger-cta', onClick: () => dispatchMultimodalStage(data.title, h(MultimodalChartCard, { data, inStage: true }), data.subtitle) }, '在右侧舞台查看 ▸')),
    view === 'chart' ? (isL ? cl('div', 'mm-chart-canvas', svg, tip) : svg) : h(MultimodalDataTable, { data: { columns: (isL ? ['周期', '数值', '说明'] : ['科目', '变动值', '结余']).map((label, i) => ({ key: 'abc'[i]!, label, ...(i === 1 || (!isL && i === 2) ? num : {}) })), rows }, inStage }))
}
