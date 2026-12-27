import type { ReactNode } from 'react'

import {
  metricValue,
  roasFromBackend,
  type CommerceDiagnosticsDTO,
  type DiagnosticAction,
  type MetricCell,
} from '../../../../domain/evo-contracts.js'
import { InfoPopover, StatusDot } from '../ui/atelier-primitives.js'
import { BusinessActionGroup } from './BusinessActionGroup.js'

/**
 * UI-T16 (T-W3-02, Stitch A08c / 98-S2 / 108): storefront diagnostics with a hard fact /
 * inference split.
 *
 * The top half renders backend metric cells verbatim: a `missing` cell shows `—` and never `0`,
 * and the component performs no ROI arithmetic at all (`roas` is backend-issued; a
 * missing ad spend already made the backend send `roas: missing`). The bottom half is a
 * physically separated warm-stone block with a 3px amber left rule and an explicit
 * `模型推断` label; its statements are hypotheses, not measurements.
 */

const MISSING_MARK = '\u2014'

const METRIC_ROWS: readonly {
  readonly key: keyof CommerceDiagnosticsDTO['coreMetrics']
  readonly label: string
  readonly format: 'count' | 'percent' | 'money' | 'ratio'
}[] = [
  { key: 'sessions', label: '独立访客', format: 'count' },
  { key: 'conversionRatePct', label: '转化率', format: 'percent' },
  { key: 'adSpend', label: '广告花费', format: 'money' },
  { key: 'roas', label: '实测 ROAS（净投产比）', format: 'ratio' },
]

const NUMBER_FORMAT = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })

function metricText(cell: MetricCell, format: 'count' | 'percent' | 'money' | 'ratio'): string {
  const numeric = metricValue(cell)
  if (numeric === null) return MISSING_MARK
  const value = NUMBER_FORMAT.format(numeric)
  if (format === 'percent') return `${value}%`
  return value
}

function metricMeta(cell: MetricCell): string {
  if (cell.state === 'missing') return `未接入 · ${cell.periodLabel}`
  return cell.currency !== undefined && cell.currency !== ''
    ? `${cell.currency} · ${cell.periodLabel}`
    : cell.periodLabel
}

export interface CommerceDiagnosticsCardProps {
  readonly diagnostics: CommerceDiagnosticsDTO
  readonly inStage?: boolean | undefined
  readonly onInvoke?: (action: DiagnosticAction) => void
  readonly title?: string
}

export function CommerceDiagnosticsCard({
  diagnostics,
  inStage,
  onInvoke,
  title = '独立站经营诊断',
}: CommerceDiagnosticsCardProps): ReactNode {
  const adSpendMissing = metricValue(diagnostics.coreMetrics.adSpend) === null
  const backendRoas = roasFromBackend(diagnostics)
  const cells = METRIC_ROWS.map((row) => ({ ...row, cell: diagnostics.coreMetrics[row.key] }))
  const anyMissing = cells.some((entry) => metricValue(entry.cell) === null)
  return (
    <section
      className="commerce-diagnostics-card sage-chat-card-l2"
      data-node-kind="commerce-diagnostics"
      data-in-stage={inStage ? 'true' : undefined}
      aria-label="独立站经营诊断"
    >
      <header className="sage-chat-card-head commerce-diagnostics-head">
        <strong>{title}</strong>
        <span className="commerce-diagnostics-status" data-metric-coverage={anyMissing ? 'partial' : 'complete'}>
          {anyMissing ? '部分数据源未接入' : '全部数据源已接入'}
        </span>
      </header>
      <p className="commerce-diagnostics-note">后端事实直出 · 缺失显示「—」· 不补 0 · 不前端换算</p>

      <div className="commerce-metrics" role="list" aria-label="事实度量">
        {cells.map(({ key, label, format, cell }) => {
          const isRoasBlocked = key === 'roas' && (
            adSpendMissing || backendRoas === null
          )
          const isSpendOrRoas = key === 'adSpend' || key === 'roas'
          const displayValue = isRoasBlocked ? MISSING_MARK : metricText(cell, format)
          const isMissing = isRoasBlocked || metricValue(cell) === null
          return (
            <div
              className="commerce-metric"
              role="listitem"
              key={key}
              data-metric-key={key}
              data-metric-state={isMissing ? 'missing' : cell.state}
            >
              <span className="commerce-metric-label">
                {label}
                {isMissing && isSpendOrRoas ? (
                  <InfoPopover
                    label="数据源未接入说明"
                    content="广告花费数据源未接入，系统严格阻断前端估算投产比，不以 0 充数"
                  />
                ) : null}
              </span>
              <span className={isMissing ? 'commerce-metric-value commerce-metric-missing ds1-num' : 'commerce-metric-value ds1-num'}>
                {isMissing ? <StatusDot tone="warning" /> : null}
                {displayValue}
              </span>
              <span className="commerce-metric-meta">{metricMeta(cell)}</span>
            </div>
          )
        })}
      </div>
      {adSpendMissing ? (
        <p className="commerce-diagnostics-note" role="note">
          广告花费未接入，暂不计算投产比（避免误导）
        </p>
      ) : null}

      <div className="commerce-derived" data-model-inference="true">
        <div className="commerce-derived-head">
          <span className="commerce-derived-badge">模型推断 · 仅供参考</span>
          <span className="commerce-derived-note">非实测结论，需人工核实</span>
        </div>
        {diagnostics.derivedInsights.length === 0 ? (
          <p className="commerce-derived-empty">本次没有模型推断。</p>
        ) : (
          <ul className="commerce-derived-list">
            {diagnostics.derivedInsights.map((insight) => (
              <li key={insight.hypothesisId} data-hypothesis-id={insight.hypothesisId}>
                {insight.statement}
              </li>
            ))}
          </ul>
        )}
      </div>

      <BusinessActionGroup
        actions={diagnostics.actions}
        {...(onInvoke === undefined ? {} : { onInvoke })}
      />
    </section>
  )
}
