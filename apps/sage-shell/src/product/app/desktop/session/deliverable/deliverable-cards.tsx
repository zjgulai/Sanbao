import type { ReactNode } from 'react'
import type { DeliverableEvidencePassportBlock, DeliverableKpiItem, DeliverableViewNormalizedV1 } from '../../../../../domain/deliverable-view-types.js'
import { StatusDot } from '../../ui/atelier-primitives.js'
import { MultimodalDataTable } from '../multimodal/multimodal-table.js'
import { bg, ce as h, DeliverableChartBlock, DeliverableDiffBlock, DeliverableEvidencePassport, DeliverableFileDownloads, dvCard, el, nt, tb } from './deliverable-visuals.js'

const TONE = { success: '已核验', warning: '待补核', danger: '需关注', neutral: '只读' } as const
const kpi = (it: DeliverableKpiItem, full: boolean) => { const m = it.state === 'missing' || it.value === null; return h('div', { key: it.kpiId, className: 'det-calc-supplement-s3 dv-kpi', 'data-kpi-state': m ? 'missing' : 'value' }, el('span', 'dv-note', it.label), el('span', 'dv-kpi-val', m ? '—' : it.value + (it.unit ? ' ' + it.unit : '')), full && it.delta && !m ? el('span', 'dv-note', it.delta) : null) }

export const DeliverableSummaryCard = ({ view }: { readonly view: DeliverableViewNormalizedV1 }): ReactNode => {
  const ks = view.blocks.flatMap((b) => b.blockType === 'kpi_strip' ? b.items : []).slice(0, 3)
  return h('div', { className: 'dv-root', 'data-node-kind': 'deliverable-view', 'data-verdict': view.verdict },
    el('div', 'mm-chart-head', h(StatusDot, { tone: view.tone, label: view.summary ?? view.title }), bg(TONE[view.tone], undefined, view.tone)),
    ks.length ? el('div', 'dv-sum-kpis', ...ks.map((x) => kpi(x, false))) : null, nt(`${view.blocks.length} 积木 · ${view.actionCeiling}`))
}

export const DeliverableStageView = ({ view, onSuggest }: { readonly view: DeliverableViewNormalizedV1; readonly onSuggest?: ((t: string) => void) | undefined }): ReactNode => {
  const ps = view.blocks.filter((b): b is DeliverableEvidencePassportBlock => b.blockType === 'evidence_passport')
  const pin: readonly DeliverableEvidencePassportBlock[] = ps.length ? ps : [{ blockId: 'p0', blockType: 'evidence_passport', title: '证据护照', dismissible: false, verifiedFacts: [], assumptionsAndBoundaries: [], missingDataNotes: ['边界声明'], nonEquivalenceStatement: view.nonEquivalenceNotice, sources: [] }]
  return h('div', { className: 'dv-root', 'data-deliverable-stage': 'true', 'data-action-ceiling': view.actionCeiling },
    view.blocks.filter((b) => b.blockType !== 'evidence_passport').map((b) => {
      if (b.blockType === 'verdict_banner') return dvCard(b.blockId, 'verdict_banner', b.title,
        el('div', 'mm-chart-head', h(StatusDot, { tone: b.tone, label: b.title }), el('div', 'mm-inline-row', bg(b.verdict), ...b.badges.slice(0, 3).map((t, i) => bg(t, i)))),
        b.headline ? el('p', 'control-note', b.headline) : null, b.indeterminate && b.missingFields?.length ? nt('缺失：' + b.missingFields.join('、')) : null, b.nonEquivalenceBanner ? nt(b.nonEquivalenceBanner) : null)
      if (b.blockType === 'kpi_strip') return dvCard(b.blockId, 'kpi_strip', b.title, h('strong', null, b.title), el('div', 'dv-sum-kpis', ...b.items.map((x) => kpi(x, true))))
      if (b.blockType === 'data_table') return dvCard(b.blockId, 'data_table', b.title, h(MultimodalDataTable, { inStage: true, data: { title: b.title, subtitle: `${b.columns.length}列·${b.rows.length}行`, columns: b.columns, rows: b.rows, filterable: b.rows.length >= 6 } }))
      if (b.blockType === 'chart_spec') return h(DeliverableChartBlock, { key: b.blockId, b })
      if (b.blockType === 'action_board') return dvCard(b.blockId, 'action_board', b.title, el('div', 'mm-chart-head', h('strong', null, b.title), bg('只读')),
        !b.items.length ? nt('无建议') : h('ul', { className: 'dv-acts' }, b.items.map((it) => h('li', { key: it.id, className: 'det-calc-supplement-s3' }, h('span', null, it.summary),
          el('div', 'mm-inline-row', it.priority ? bg(it.priority) : null, it.ownerRole ? el('span', 'dv-note', it.ownerRole) : null, it.impact ? el('span', 'dv-note', it.impact) : null,
            tb('复制', () => { void navigator.clipboard?.writeText(it.summary).catch(() => {}) }), onSuggest ? tb('代入对话', () => onSuggest(it.suggestPrompt ?? it.summary)) : null)))))
      return b.blockType === 'diff_panel' ? h(DeliverableDiffBlock, { key: b.blockId, b }) : h(DeliverableFileDownloads, { key: b.blockId, b })
    }),
    pin.map((p) => h(DeliverableEvidencePassport, { key: p.blockId, b: p })))
}
