import type { ReactNode } from 'react'

import type { DesktopRouteMetrics } from './route-metrics-parsers.js'

/** A17: the models pane's per-route usage section. Extracted so the pane stays under the 800-line
 *  census cap; it renders only what the reader produced, and says so when nothing is attributed. */
export function RouteMetricsSection({ routeMetrics }: { readonly routeMetrics?: DesktopRouteMetrics | null }): ReactNode {
  if (routeMetrics === undefined || routeMetrics === null) return null
  return <section className="settings-observed-group settings-observed-card" aria-label="各模型用量统计">
    <div className="models-section-head">
      <h3>各模型用量统计</h3>
      <span className="usage-kpi-sub">按模型统计对话轮次与消耗</span>
    </div>
    {routeMetrics.routes.length === 0
      ? <p className="settings-observed-note">{routeMetrics.unattributedTurns > 0
        ? `还没有分模型统计的对话；有 ${String(routeMetrics.unattributedTurns)} 轮未记录所属模型。`
        : '还没有分模型统计的对话。'}</p>
      : <div className="usage-table-wrap"><table className="usage-table" aria-label="各模型用量列表">
        <thead>
          <tr>
            <th scope="col">模型</th>
            <th scope="col" className="is-num">轮次</th>
            <th scope="col" className="is-num">失败</th>
            <th scope="col" className="is-num">输入</th>
            <th scope="col" className="is-num">输出</th>
            <th scope="col" className="is-num">缓存</th>
          </tr>
        </thead>
        <tbody>
          {routeMetrics.routes.map((bucket) => <tr key={bucket.route}>
            <td>
              {bucket.route}
              {bucket.failuresByCode.length === 0 ? null : <small className="settings-observed-detail">{`异常原因：${bucket.failuresByCode.map((entry) => `${entry.code} ×${String(entry.turns)}`).join(' · ')}${bucket.failureCodesOmitted > 0 ? `（另 ${String(bucket.failureCodesOmitted)} 种未列出）` : ''}`}</small>}
            </td>
            <td className="is-num">{String(bucket.turns)}</td>
            <td className="is-num">{String(bucket.failedTurns)}</td>
            <td className="is-num">{String(bucket.inputTokens)}</td>
            <td className="is-num">{String(bucket.outputTokens)}</td>
            <td className="is-num">{String(bucket.cacheReadTokens)}</td>
          </tr>)}
        </tbody>
      </table></div>}
    {routeMetrics.routes.length > 0 && routeMetrics.unattributedTurns > 0
      ? <p className="settings-observed-note">{`另有 ${String(routeMetrics.unattributedTurns)} 轮未记录所属模型，未计入上表。`}</p>
      : null}
  </section>
}
