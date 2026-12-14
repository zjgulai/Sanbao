/** SAGE-W4-03: the Instant Clipper HUD capsule (renderer side).
 *
 * Presentation only. The numbers come from the real product modules — `parseCrossBorderClipText`
 * reads the pasted labels, `computeInstantClipperMetrics` does the money model — so the HUD can
 * never disagree with the engine. On archive the capsule hands one snapshot object up through
 * `onArchive`; it touches no filesystem, no network, and no `main/` module (LAYER_RULES).
 *
 * Snapshot DTO has one home in appservice/contracts.ts.
 */
import { useMemo, type ReactNode } from 'react'
import type { MatterClipperSnapshot } from '../../../../appservice/contracts.js'

import { computeInstantClipperMetrics, type ClipperCostInput, type ClipperMetrics } from '../../../commerce/instant-clipper-calc.js'
import { parseCrossBorderClipText } from '../../../commerce/instant-clipper-parse.js'


export interface MatterClipperCapsuleProps {
  readonly sourceText?: string
  readonly title?: string
  readonly onArchive?: (payload: MatterClipperSnapshot) => void
  readonly archiveState?: 'idle' | 'archiving' | 'archived' | 'failed'
  readonly disabled?: boolean
}

type ClipAnalysis =
  | { readonly ok: true; readonly input: ClipperCostInput; readonly metrics: ClipperMetrics; readonly sourceText: string; readonly skipped: number; readonly notice: string | null }
  | { readonly ok: false; readonly notice: string; readonly code: string; readonly skipped: number }

const DASH = '—'

const STATE_LABEL: Readonly<Record<'idle' | 'archiving' | 'archived' | 'failed', string>> = {
  idle: '待存入',
  archiving: '正在存入',
  archived: '已存入收件箱',
  failed: '存入未成功',
}

const BUTTON_LABEL: Readonly<Record<'idle' | 'archiving' | 'archived' | 'failed', string>> = {
  idle: '存入事项收件箱',
  archiving: '正在存入…',
  archived: '已存入，可再存一份',
  failed: '再试一次',
}

/** Non-finite never reaches the screen: `Infinity` (break-even ROAS with no contribution margin)
 *  and `NaN` both render as an em dash. */
function formatMetric(value: number, digits: number, suffix = ''): string {
  return Number.isFinite(value) ? `${value.toFixed(digits)}${suffix}` : DASH
}

export function MatterClipperCapsule(props: MatterClipperCapsuleProps): ReactNode {
  const raw = props.sourceText ?? ''
  const analysis = useMemo<ClipAnalysis | null>(() => {
    if (raw.trim() === '') return null
    const clip = parseCrossBorderClipText(raw)
    const skipped = clip.unrecognized.length
    const input = clip.toInput()
    const result = computeInstantClipperMetrics(input)
    if (result.ok === true) {
      return {
        ok: true,
        input,
        metrics: result.metrics,
        sourceText: raw,
        skipped,
        notice: result.metrics.warnings[0] ?? null,
      }
    }
    return { ok: false, notice: result.reason, code: result.code, skipped }
  }, [raw])

  const state = props.archiveState ?? 'idle'
  const busy = props.disabled === true || state === 'archiving'
  const archivable = analysis !== null && analysis.ok === true
  const heading = (props.title ?? '').trim()

  const handleArchive = (): void => {
    if (analysis === null || analysis.ok !== true) return
    const metrics = analysis.metrics
    const base = {
      sourceText: analysis.sourceText,
      market: analysis.input.market,
      grossUnitPrice: analysis.input.grossUnitPrice,
      netMarginPct: metrics.netMarginPct,
      breakEvenRoas: metrics.breakEvenRoas,
      recommendedTargetUnitCostCny: metrics.recommendedTargetUnitCostCny,
      chargeableWeightKg: metrics.chargeableWeightKg,
      netProfitUnit: metrics.netProfitUnit,
    }
    const title = (props.title ?? '').trim()
    props.onArchive?.(title === '' ? base : { ...base, title })
  }

  return (
    <section className="matter-clipper-capsule" data-archive-state={state} aria-label="即时剪贴快照">
      <header className="matter-clipper-head">
        <h2 className="matter-clipper-title">{heading === '' ? '剪贴快照' : heading}</h2>
        <span className="matter-clipper-state">{STATE_LABEL[state]}</span>
      </header>

      {analysis === null ? (
        <p className="matter-clipper-empty">把卖家后台或表格里的一段数据粘贴进来，自动算出净毛利率、保本 ROAS 与建议目标拿货价。</p>
      ) : analysis.ok === false ? (
        <div className="matter-clipper-refusal">
          <p className="matter-clipper-note" data-tone="danger">{analysis.notice}</p>
          <p className="matter-clipper-code" data-tech-detail="true">{analysis.code}</p>
          {analysis.skipped > 0 ? <p className="matter-clipper-skipped">已跳过 {analysis.skipped} 行未识别内容。</p> : null}
        </div>
      ) : (
        <>
          <dl className="matter-clipper-strip">
            <div className="matter-clipper-metric">
              <dt className="matter-clipper-metric-label">净毛利率</dt>
              <dd className="matter-clipper-metric-value">{formatMetric(analysis.metrics.netMarginPct, 2, '%')}</dd>
            </div>
            <div className="matter-clipper-metric">
              <dt className="matter-clipper-metric-label">保本 ROAS</dt>
              <dd className="matter-clipper-metric-value">{formatMetric(analysis.metrics.breakEvenRoas, 2)}</dd>
            </div>
            <div className="matter-clipper-metric">
              <dt className="matter-clipper-metric-label">建议目标拿货价</dt>
              <dd className="matter-clipper-metric-value">{formatMetric(analysis.metrics.recommendedTargetUnitCostCny, 2, ' 元')}</dd>
            </div>
          </dl>
          {analysis.notice !== null ? <p className="matter-clipper-note">{analysis.notice}</p> : null}
          {analysis.skipped > 0 ? <p className="matter-clipper-skipped">已跳过 {analysis.skipped} 行未识别内容。</p> : null}
        </>
      )}

      <footer className="matter-clipper-footer">
        <button type="button" className="matter-clipper-archive" onClick={handleArchive} disabled={busy || !archivable}>
          {BUTTON_LABEL[state]}
        </button>
        {state === 'failed' ? <p className="matter-clipper-failure">这次没有存入，文件位置或磁盘可能有问题，可以再试一次。</p> : null}
      </footer>
    </section>
  )
}
