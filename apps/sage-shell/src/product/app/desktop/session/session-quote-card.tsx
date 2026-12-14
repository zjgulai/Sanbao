import { useState, type ReactNode } from 'react'

import type { DesktopUsage } from '../client/client.js'
import { Icon } from '../ui/icons.js'

/**
 * app_a05 / app_a05b: in-session workflow quote & insufficient-balance card.
 *
 * Honest invariant: unread or undisclosed balances never fabricate a numeric `0`;
 * insufficient balance only computes `shortfall` when both estimated cost and
 * real balance are numeric.
 */

export interface QuoteBalanceVerdict {
  readonly kind: 'sufficient' | 'insufficient' | 'unread'
  readonly balanceLabel: string
  readonly availableNumeric: number | null
  readonly shortfall: number | null
}

export function evaluateQuoteBalance(
  usage?: DesktopUsage,
  estimatedCredits: number | null = null,
): QuoteBalanceVerdict {
  if (usage === undefined || usage.state !== 'read') {
    return {
      kind: 'unread',
      balanceLabel: '当前余额暂未读取（不以 0 充数）',
      availableNumeric: null,
      shortfall: null,
    }
  }
  const hasPlan = usage.plan.total > 0
  const hasResources = usage.resources.total > 0
  if (!hasPlan && !hasResources) {
    return {
      kind: 'unread',
      balanceLabel: '当前余额暂未披露（不以 0 充数）',
      availableNumeric: null,
      shortfall: null,
    }
  }
  const availableNumeric = hasPlan ? usage.plan.remaining : usage.resources.remaining
  const balanceLabel = hasPlan
    ? `当前计划剩余 ${String(usage.plan.remaining)} / ${String(usage.plan.total)}`
    : `当前资源剩余 ${String(usage.resources.remaining)} / ${String(usage.resources.total)}`

  if (estimatedCredits !== null && Number.isFinite(estimatedCredits) && estimatedCredits > availableNumeric) {
    return {
      kind: 'insufficient',
      balanceLabel,
      availableNumeric,
      shortfall: estimatedCredits - availableNumeric,
    }
  }
  if (availableNumeric <= 0 && (estimatedCredits === null || estimatedCredits > 0)) {
    return {
      kind: 'insufficient',
      balanceLabel,
      availableNumeric,
      shortfall: estimatedCredits !== null && estimatedCredits > availableNumeric ? estimatedCredits - availableNumeric : null,
    }
  }
  return {
    kind: 'sufficient',
    balanceLabel,
    availableNumeric,
    shortfall: null,
  }
}

export interface SessionQuoteCardProps {
  readonly title: string
  readonly deliverableSummary: string
  readonly basisSummary: string
  readonly steps?: readonly string[]
  readonly usage?: DesktopUsage
  readonly estimatedCredits?: number | null
  readonly validMinutes?: number
  readonly busy?: boolean
  readonly onAccept?: () => void
  readonly onReject?: () => void
  readonly onOpenBilling?: () => void
}

export function SessionQuoteCard({
  title,
  deliverableSummary,
  basisSummary,
  steps = [],
  usage,
  estimatedCredits = null,
  validMinutes = 30,
  busy = false,
  onAccept,
  onReject,
  onOpenBilling,
}: SessionQuoteCardProps): ReactNode {
  const [detailsOpen, setDetailsOpen] = useState(false)
  const balance = evaluateQuoteBalance(usage, estimatedCredits)

  if (balance.kind === 'insufficient') {
    return (
      <section
        className="sage-chat-card-l2 sage-quote-card"
        data-quote-state="insufficient"
        data-tone="danger"
        aria-label="工作流报价余额不足"
      >
        <div className="sage-chat-card-head">
          <strong><Icon name="clock" size={14} /> 工作流报价</strong>
          <span className="sage-tone-badge" data-tone="danger">余额不足</span>
        </div>
        <p className="control-note" role="status">
          余额不足，暂无法开始执行{balance.shortfall !== null ? `（还差 ${String(balance.shortfall)}）` : ''}。
        </p>
        <div className="sage-quote-rows">
          <div className="sage-quote-row">
            <span className="sage-quote-label">工作流</span>
            <span>{title}</span>
          </div>
          {estimatedCredits !== null
            ? <div className="sage-quote-row">
              <span className="sage-quote-label">预计消耗</span>
              <span>{`${String(estimatedCredits)} 额度`}</span>
            </div>
            : null}
          <div className="sage-quote-row">
            <span className="sage-quote-label">当前余额</span>
            <span>{balance.balanceLabel}</span>
          </div>
          {balance.shortfall !== null
            ? <div className="sage-quote-row">
              <span className="sage-quote-label">还差</span>
              <span>{String(balance.shortfall)}</span>
            </div>
            : null}
        </div>
        <p className="control-note">补充额度后回到会话点击继续即可运行。</p>
        <div className="control-actions">
          {onReject !== undefined
            ? <button type="button" className="text-button" disabled={busy} onClick={onReject}>取消</button>
            : null}
          <button
            type="button"
            className="primary-button"
            disabled={busy || onOpenBilling === undefined}
            onClick={onOpenBilling}
          >
            去用量与账单
          </button>
        </div>
      </section>
    )
  }

  return (
    <section
      className="sage-chat-card-l2 sage-quote-card"
      data-quote-state={balance.kind === 'unread' ? 'unread' : 'ready'}
      data-tone="brand"
      aria-label="工作流报价待确认"
    >
      <div className="sage-chat-card-head">
        <strong><Icon name="clock" size={14} /> 需要你确认 · 工作流报价</strong>
        <span className="sage-tone-badge" data-tone="brand">{`报价有效 ${String(validMinutes)} 分钟`}</span>
      </div>
      <div className="sage-quote-rows">
        <div className="sage-quote-row">
          <span className="sage-quote-label">交付物</span>
          <span>{deliverableSummary}</span>
        </div>
        <div className="sage-quote-row">
          <span className="sage-quote-label">本次依据</span>
          <span>{basisSummary}</span>
        </div>
        <div className="sage-quote-row">
          <span className="sage-quote-label">余额状态</span>
          <span>{balance.balanceLabel}</span>
        </div>
        {estimatedCredits !== null
          ? <div className="sage-quote-row">
            <span className="sage-quote-label">预计消耗</span>
            <span>{`${String(estimatedCredits)} 额度`}</span>
          </div>
          : null}
      </div>
      {detailsOpen
        ? <div className="sage-quote-details" aria-label="报价详情">
          <p className="control-note">确认仅签收范围，实际执行后可按交付结果验收或申诉。</p>
          {steps.length > 0
            ? <ol className="workspace-list">
              {steps.map((step, idx) => <li key={idx} className="matter-row"><span>{`${String(idx + 1)}. ${step}`}</span></li>)}
            </ol>
            : null}
        </div>
        : null}
      <div className="control-actions">
        {onReject !== undefined
          ? <button type="button" className="text-button" disabled={busy} onClick={onReject}>不用了</button>
          : null}
        <button
          type="button"
          className="text-button"
          aria-expanded={detailsOpen}
          disabled={busy}
          onClick={() => setDetailsOpen((open) => !open)}
        >
          {detailsOpen ? '收起详情' : '看详情'}
        </button>
        <button
          type="button"
          className="primary-button"
          disabled={busy || onAccept === undefined}
          onClick={onAccept}
        >
          使用
        </button>
      </div>
    </section>
  )
}
