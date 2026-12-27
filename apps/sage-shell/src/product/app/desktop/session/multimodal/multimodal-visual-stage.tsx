import { createElement as h, useId, useState, type ReactNode } from 'react'
import { StatusDot } from '../../ui/atelier-primitives.js'
import { SegmentedControl } from '../../ui/segmented-control.js'
import { dispatchMultimodalStage } from './multimodal-table.js'
export interface VisualAnnotationBox { readonly id: string; readonly marker: string; readonly tone: 'risk' | 'pass'; readonly label: string; readonly detail: string; readonly x: number; readonly y: number; readonly w: number; readonly h: number }
export interface VisualAnnotationStageData { readonly title: string; readonly subtitle?: string; readonly beforeLabel?: string; readonly afterLabel?: string; readonly boxes: readonly VisualAnnotationBox[] }
const sv = (k: string) => `var(--sage-${k})`, MODES = [{ value: 'annotations', label: '瑕疵标注' }, { value: 'compare', label: '前后滑杆对比' }] as const
const rc = (x: number, y: number, w: number, ht: number, rx: number, fill: string, stroke?: string, sw?: number, sd?: string) => h('rect', { x, y, width: w, height: ht, rx, fill, stroke, strokeWidth: sw, strokeDasharray: sd })
const tx = (x: number, y: number, t: string, fill: string, fs = 10, a = 'middle') => h('text', { x, y, textAnchor: a, fill: sv(fill), fontSize: fs, fontWeight: 600 }, t)
function ProductSvg({ refined }: { readonly refined: boolean }): ReactNode {
  return h('g', null,
    rc(0, 0, 360, 240, 0, sv(refined ? 'surface' : 'raised')),
    !refined && h('g', null, rc(18, 18, 126, 32, 6, sv('danger-soft')), tx(28, 38, '医生推荐 · 100% 有效', 'danger', 11, 'start')),
    h('ellipse', { cx: 195, cy: 196, rx: 64, ry: 11, fill: sv('border') }),
    rc(150, 66, 90, 128, 18, sv(refined ? 'd2' : 'd5')), rc(174, 42, 42, 26, 8, sv('d1')), rc(166, 106, 58, 44, 6, sv('surface')),
    tx(195, 126, 'PURE MIST', 'ink'), tx(195, 140, '300 ml', 'muted', 9),
    refined && h('g', null, rc(256, 20, 84, 24, 6, sv('success-soft')), tx(298, 36, '白底合规', 'success')))
}
export function VisualAnnotationStage({ data, inStage = false }: { readonly data: VisualAnnotationStageData; readonly inStage?: boolean }): ReactNode {
  const [mode, setMode] = useState<'annotations' | 'compare'>('annotations'), [act, setAct] = useState<string | null>(data.boxes[0]?.id ?? null), [pct, setPct] = useState(50)
  const clip = 'mm-clip-' + useId().replace(/[^a-zA-Z0-9_-]/gu, ''), clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v))), sx = 3.6 * pct
  const drag = (el: HTMLElement, x: number) => { const r = el.getBoundingClientRect(); if (r.width > 0) setPct(clamp((x - r.left) / r.width * 100)) }
  return h('div', { className: 'mm-visual-stage', 'data-visual-mode': mode },
    h('div', { className: 'mm-chart-head' },
      h('div', { className: 'artifact-trigger-main' }, h('strong', { className: 'artifact-trigger-title' }, data.title), data.subtitle && h('span', { className: 'artifact-trigger-summary' }, data.subtitle)),
      h(SegmentedControl, { options: MODES, value: mode, onChange: v => setMode(v as 'annotations' | 'compare'), label: '视觉审图模式', roleMode: 'tablist' }),
      !inStage && h('button', { type: 'button', className: 'artifact-trigger-cta', onClick: () => dispatchMultimodalStage(data.title, h(VisualAnnotationStage, { data, inStage: true }), data.subtitle) }, '在右侧舞台查看 ▸')),
    h('div', { className: 'mm-visual-canvas' }, mode === 'annotations'
      ? h('svg', { className: 'mm-chart-svg', role: 'img', 'aria-label': data.title + '主图标注画布', viewBox: '0 0 360 240' },
          h(ProductSvg, { refined: false }),
          data.boxes.map(b => { const on = act === b.id, c = sv(b.tone === 'risk' ? 'danger' : 'success'); return h('g', { key: b.id, className: 'mm-visual-box', 'data-active': on ? 'true' : undefined, 'data-tone': b.tone, onMouseEnter: () => setAct(b.id), onClick: () => setAct(b.id) },
            rc(b.x, b.y, b.w, b.h, 6, 'transparent', c, on ? 2.5 : 1.5, on ? undefined : '4 3'),
            h('circle', { cx: b.x, cy: b.y, r: 10, fill: c }), tx(b.x, b.y + 4, b.marker, 'surface', 11)) }))
      : h('div', { className: 'mm-visual-slider', style: { touchAction: 'none', userSelect: 'none' }, onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => { e.currentTarget.setPointerCapture?.(e.pointerId); drag(e.currentTarget, e.clientX) }, onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => { if (e.buttons & 1) drag(e.currentTarget, e.clientX) } },
          h('svg', { className: 'mm-chart-svg', role: 'img', 'aria-label': '原图与精修图对比画布', viewBox: '0 0 360 240' },
            h('defs', null, h('clipPath', { id: clip }, rc(0, 0, sx, 240, 0, '#000'))),
            h(ProductSvg, { refined: true }), h('g', { clipPath: `url(#${clip})` }, h(ProductSvg, { refined: false })),
            h('line', { x1: sx, y1: 0, x2: sx, y2: 240, stroke: sv('primary'), strokeWidth: 2 }),
            tx(14, 226, data.beforeLabel ?? '原图', 'muted', 10, 'start'), tx(346, 226, data.afterLabel ?? '精修图', 'muted', 10, 'end')),
          h('button', { type: 'button', role: 'slider', className: 'mm-visual-slider-handle', 'aria-label': '前后对比分界线', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct, style: { position: 'absolute', top: '50%', left: pct + '%', transform: 'translate(-50%,-50%)' },
            onKeyDown: (e: React.KeyboardEvent) => { const m: Record<string, number> = { ArrowLeft: pct - 5, ArrowRight: pct + 5, Home: 0, End: 100 }; if (e.key in m) { e.preventDefault(); setPct(clamp(m[e.key]!)) } } }, '↔'))),
    h('ul', { className: 'mm-visual-list' }, data.boxes.map(b => h('li', { key: b.id },
      h('button', { type: 'button', className: 'mm-visual-item', 'data-active': act === b.id ? 'true' : undefined, 'data-tone': b.tone, onMouseEnter: () => setAct(b.id), onClick: () => setAct(b.id) },
        h(StatusDot, { tone: b.tone === 'risk' ? 'danger' : 'success', label: b.marker + ' ' + b.label }), h('span', { className: 'assistant-role-meta' }, b.detail))))))
}
