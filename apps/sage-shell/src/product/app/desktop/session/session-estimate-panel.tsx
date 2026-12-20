import { useState, type ReactNode } from 'react'

import { Icon } from '../ui/icons.js'
import { explainRefusal } from '../ui/reason-copy.js'

/**
 * CUX-05 (ADR-0585 §6 #9 / Figma 2736:* & 761:2): task scope & usage estimate panel
 * covering all 9 estimate lifecycle states plus the quota-exhausted guard card.
 * Honest invariant: `unavailable` never fabricates numeric values such as `0`.
 */

export type EstimatePanelState =
  | 'selected-50'
  | 'pending-estimate'
  | 'checking'
  | 'estimated'
  | 'approved'
  | 'rejected-pending-estimate'
  | 'rejected-estimated'
  | 'rejected-direct'
  | 'unavailable'
  | 'unavailable-editing-scope'

export interface EstimatePanelData {
  readonly state: EstimatePanelState
  readonly scopeSummary?: string | null
  readonly estimatedUsageLabel?: string | null
  readonly maxItems?: number | null
  readonly code?: string | null
  readonly techDetail?: string | null
}

export interface ActionDockQuotaInfo {
  readonly exhausted: boolean
  readonly headline?: string | null
  readonly detail?: string | null
  readonly code?: string | null
  readonly techDetail?: string | null
  readonly canAdjustScope?: boolean
  readonly canOpenBilling?: boolean
  readonly resumeLabel?: string
}

export interface SessionEstimatePanelProps {
  readonly estimate?: EstimatePanelData | null
  readonly quota?: ActionDockQuotaInfo | null
  readonly busy?: boolean
  readonly onRequestEstimate?: () => void
  readonly onApproveEstimate?: () => void
  readonly onRejectEstimate?: () => void
  readonly onEditScope?: (nextScope: string) => void
  readonly onRetryEstimate?: () => void
  readonly onOpenBilling?: () => void
  readonly onResumeAfterQuota?: () => void
}

interface EstimateCopy {
  readonly badge: string
  readonly tone: 'brand' | 'success' | 'warning'
  readonly headline: string
  readonly body: string
}

function describeEstimateState(estimate: EstimatePanelData): EstimateCopy {
  const scopeText = estimate.scopeSummary?.trim() || (estimate.maxItems !== undefined && estimate.maxItems !== null
    ? `当前已选范围：最多 ${String(estimate.maxItems)} 项`
    : '当前已选范围待确认')
  switch (estimate.state) {
    case 'selected-50':
      return {
        badge: '已选范围',
        tone: 'brand',
        headline: scopeText,
        body: '已选定处理范围，尚未执行消耗预估；确认后将按实际范围核对用量。',
      }
    case 'pending-estimate':
      return {
        badge: '待估算',
        tone: 'brand',
        headline: scopeText,
        body: '正在准备本次任务的参考用量预估，尚未开始正式执行。',
      }
    case 'checking':
      return {
        badge: '核对中',
        tone: 'brand',
        headline: scopeText,
        body: '正在核对范围边界与当前额度可用状态，请稍候。',
      }
    case 'estimated':
      return {
        badge: '估算完成',
        tone: 'success',
        headline: estimate.estimatedUsageLabel?.trim()
          ? `参考估算：${estimate.estimatedUsageLabel.trim()}（仅为估算值）`
          : '参考估算已生成（未提供数值，不以空数充数）',
        body: scopeText,
      }
    case 'approved':
      return {
        badge: '已批准',
        tone: 'success',
        headline: '已批准按当前范围执行',
        body: estimate.estimatedUsageLabel?.trim()
          ? `${scopeText} · 参考估算 ${estimate.estimatedUsageLabel.trim()}`
          : scopeText,
      }
    case 'rejected-pending-estimate':
      return {
        badge: '已拒绝待估算',
        tone: 'warning',
        headline: '已暂缓上次处理范围，等待重估',
        body: `${scopeText} · 调整范围后可重新发起估算。`,
      }
    case 'rejected-estimated':
      return {
        badge: '已拒绝已估算',
        tone: 'warning',
        headline: estimate.estimatedUsageLabel?.trim()
          ? `已生成修订后估算：${estimate.estimatedUsageLabel.trim()}（仅为估算值）`
          : '修订后的参考估算已生成',
        body: scopeText,
      }
    case 'rejected-direct':
      return {
        badge: '直接拒绝',
        tone: 'warning',
        headline: '已直接拒绝本次执行请求',
        body: scopeText,
      }
    case 'unavailable':
      return {
        badge: '估算暂不可用',
        tone: 'warning',
        headline: '当前无法获取参考估算（暂不可用，不以空数或零替代）',
        body: estimate.code
          ? explainRefusal('估算服务暂未返回结果', estimate.code)
          : `${scopeText} · 你可以稍后重试或先收窄处理范围。`,
      }
    case 'unavailable-editing-scope':
      return {
        badge: '调整范围',
        tone: 'brand',
        headline: '估算暂不可用 · 先收窄本次范围',
        body: '在估算服务恢复前，可先缩减单次处理条数或补充限定条件。',
      }
  }
}

export function SessionEstimatePanel({
  estimate,
  quota,
  busy = false,
  onRequestEstimate,
  onApproveEstimate,
  onRejectEstimate,
  onEditScope,
  onRetryEstimate,
  onOpenBilling,
  onResumeAfterQuota,
}: SessionEstimatePanelProps): ReactNode {
  const [scopeDraft, setScopeDraft] = useState(estimate?.scopeSummary ?? '')
  const hasExhaustedQuota = quota?.exhausted === true
  if (!hasExhaustedQuota && (estimate === null || estimate === undefined)) return null

  const copy = estimate === null || estimate === undefined ? null : describeEstimateState(estimate)
  const techParts = [
    quota?.techDetail?.trim() ?? '',
    quota?.code ? `quota:${quota.code}` : '',
    estimate?.techDetail?.trim() ?? '',
    estimate?.code ? `estimate:${estimate.code}` : '',
  ].filter((part) => part !== '')

  return <div className="sage-estimate-panel"
    data-estimate-state={estimate?.state ?? 'none'}
    data-quota-exhausted={hasExhaustedQuota ? 'true' : 'false'}>
    {hasExhaustedQuota
      ? <section className="sage-chat-card-l2 sage-quota-card"
        data-frame="761:2"
        data-estimate-variant="quota-exhausted"
        data-tone="danger"
        aria-label="额度状态提醒">
        <div className="sage-chat-card-head">
          <strong><Icon name="close" size={14} /> {quota.headline?.trim() || '本月额度已用完'}</strong>
          <span className="sage-tone-badge" data-tone="danger">额度不足</span>
        </div>
        <p className="control-note">
          {quota.detail?.trim() || '已保留当前输入草稿与任务说明，本次不会继续扣费或提交执行。'}
        </p>
        {quota.code !== undefined && quota.code !== null && quota.code !== ''
          ? <p className="control-note">{explainRefusal('当前额度限制说明', quota.code)}</p>
          : null}
        <p className="control-note">如需加购云端额度，请联系企业管理员或在「用量与账单」查看详情。</p>
        {(quota.canOpenBilling !== false && onOpenBilling !== undefined) || (quota.canAdjustScope !== false && onEditScope !== undefined) || onResumeAfterQuota !== undefined
          ? <div className="control-actions">
            {quota.canOpenBilling !== false && onOpenBilling !== undefined
              ? <button type="button" className="primary-button" disabled={busy}
                onClick={onOpenBilling}>查看用量与额度</button>
              : null}
            {quota.canAdjustScope !== false && onEditScope !== undefined
              ? <button type="button" className="text-button" disabled={busy}
                onClick={() => onEditScope(scopeDraft.trim() || '按最小范围重估')}>收窄处理范围</button>
              : null}
            {onResumeAfterQuota !== undefined
              ? <button type="button" className="text-button" disabled={busy}
                onClick={onResumeAfterQuota}>{quota.resumeLabel ?? '恢复后继续'}</button>
              : null}
          </div>
          : null}
      </section>
      : null}
    {hasExhaustedQuota
      ? <input type="text" className="sg-field" aria-label="额度恢复后可继续输入"
        placeholder="额度恢复后可继续发送消息…" value="" disabled readOnly />
      : null}

    {copy !== null && estimate !== null && estimate !== undefined
      ? <section className="sage-chat-card-l1"
        data-estimate-card="true"
        data-estimate-state={estimate.state}
        aria-label="范围与消耗估算">
        <div className="sage-chat-card-head">
          <strong><Icon name="clock" size={14} /> 范围与消耗估算</strong>
          <span className="sage-tone-badge" data-tone={copy.tone}>{copy.badge}</span>
        </div>
        <p className="control-note">{copy.headline}</p>
        <p className="control-note">{copy.body}</p>
        {estimate.state === 'unavailable-editing-scope' && onEditScope !== undefined
          ? <div className="delivery-card-reason">
            <label>
              <span className="control-note">调整范围说明</span>
              <input type="text" className="sg-field" aria-label="调整范围说明"
                value={scopeDraft} placeholder="例如：仅核对最近 20 个商品"
                onChange={(event) => setScopeDraft(event.currentTarget.value)} />
            </label>
            <div className="control-actions">
              <button type="button" className="primary-button"
                disabled={busy || scopeDraft.trim() === ''}
                onClick={() => onEditScope(scopeDraft.trim())}>保存范围并重估</button>
            </div>
          </div>
          : null}
        {(estimate.state === 'selected-50' || estimate.state === 'pending-estimate' || estimate.state === 'rejected-pending-estimate') && onRequestEstimate !== undefined
          ? <div className="control-actions">
            <button type="button" className="primary-button" disabled={busy}
              onClick={onRequestEstimate}>{estimate.state === 'pending-estimate' ? '刷新估算' : '开始估算'}</button>
            {onEditScope !== undefined
              ? <button type="button" className="text-button" disabled={busy}
                onClick={() => onEditScope(scopeDraft.trim() || '重新选择范围')}>调整范围</button>
              : null}
          </div>
          : null}
        {(estimate.state === 'estimated' || estimate.state === 'rejected-estimated') && (onApproveEstimate !== undefined || onRejectEstimate !== undefined || onEditScope !== undefined)
          ? <div className="control-actions">
            {onApproveEstimate !== undefined
              ? <button type="button" className="primary-button" disabled={busy}
                onClick={onApproveEstimate}>确认按此范围继续</button>
              : null}
            {onRejectEstimate !== undefined
              ? <button type="button" className="text-button" disabled={busy}
                onClick={onRejectEstimate}>退回重估</button>
              : null}
            {onEditScope !== undefined
              ? <button type="button" className="text-button" disabled={busy}
                onClick={() => onEditScope(scopeDraft.trim() || '重新选择范围')}>调整范围</button>
              : null}
          </div>
          : null}
        {estimate.state === 'rejected-direct' && onEditScope !== undefined
          ? <div className="control-actions">
            <button type="button" className="text-button" disabled={busy}
              onClick={() => onEditScope(scopeDraft.trim() || '重新选择范围')}>调整范围</button>
          </div>
          : null}
        {estimate.state === 'unavailable' && (onRetryEstimate !== undefined || onEditScope !== undefined)
          ? <div className="control-actions">
            {onRetryEstimate !== undefined
              ? <button type="button" className="primary-button" disabled={busy}
                onClick={onRetryEstimate}>重试估算</button>
              : null}
            {onEditScope !== undefined
              ? <button type="button" className="text-button" disabled={busy}
                onClick={() => onEditScope(scopeDraft.trim() || '收窄范围')}>调整范围</button>
              : null}
          </div>
          : null}
      </section>
      : null}

    {techParts.length > 0
      ? <details className="sage-tech-detail" data-tech-detail="true">
        <summary>展开原始诊断详情</summary>
        <span>{techParts.join(' · ')}</span>
      </details>
      : null}
  </div>
}
