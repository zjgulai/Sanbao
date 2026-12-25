import { useState, type ReactNode } from 'react'

import type { DesktopUsage } from '../client/client.js'
import type { BillingQuoteBlockContext } from '../../../../domain/billing-account-state.js'
import { Icon } from '../ui/icons.js'
import {
  SessionQuoteExpiredCard,
  SessionTopupResumeCard,
  type SessionQuoteExpiredProps,
  type SessionTopupResumeProps,
} from './session-quote-closure-states.js'

export {
  SessionQuoteExpiredCard,
  SessionTopupResumeCard,
  type SessionQuoteExpiredProps,
  type SessionTopupResumeProps,
}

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
  readonly quoteBlockContext?: BillingQuoteBlockContext | null
  readonly onSwitchPersonal?: () => void
  readonly onNotifyAdmin?: () => void
  readonly onOpenWebsiteCredits?: () => void
  readonly expiredContext?: SessionQuoteExpiredProps | null
  readonly topupResumeContext?: SessionTopupResumeProps | null
}

export function buildQuoteAdminReminder(quoteBlockContext: BillingQuoteBlockContext): string {
  const accountName = quoteBlockContext.billingAccountName ?? '众妙之门 · 企业'
  return `加购提醒：工作流「${quoteBlockContext.workflowTitle}」预计需要 ${String(quoteBlockContext.requiredCredits)} credits，当前计费账户「${accountName}」可用额度不足，请企业管理员协助加购或调整上限。`
}

export async function copyAdminReminderText(summary: string): Promise<string> {
  const writeText = globalThis.navigator?.clipboard?.writeText
  if (typeof writeText !== 'function') {
    return `当前环境暂不支持自动复制，请手动复制以下加购提醒：${summary}`
  }
  try {
    await writeText.call(globalThis.navigator.clipboard, summary)
    return '已复制加购提醒摘要，可直接发给企业管理员'
  } catch {
    return `当前环境未能写入剪贴板，请手动复制以下加购提醒：${summary}`
  }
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
  quoteBlockContext,
  onSwitchPersonal,
  onNotifyAdmin,
  onOpenWebsiteCredits,
  expiredContext,
  topupResumeContext,
}: SessionQuoteCardProps): ReactNode {
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [notifyNotice, setNotifyNotice] = useState<string | null>(null)
  if (expiredContext !== undefined && expiredContext !== null) {
    return <SessionQuoteExpiredCard {...expiredContext} />
  }
  if (topupResumeContext !== undefined && topupResumeContext !== null) {
    return <SessionTopupResumeCard {...topupResumeContext} />
  }
  if (quoteBlockContext !== undefined && quoteBlockContext !== null) {
    const r = quoteBlockContext.reason
    const isCap = r === 'member_shared_cap_reached'
    const isMemberLow = r === 'member_enterprise_balance_insufficient'
    const isNoSeat = r === 'enterprise_no_shared_seat'
    const badgeText = isCap ? '共享额度用完' : isNoSeat ? '未分配席位' : '企业余额不足'
    const headingText = isCap
      ? '企业共享额度已用完，暂无法开始审核'
      : `credits 不足，需要 ${String(quoteBlockContext.requiredCredits)} credits，当前可用 ${quoteBlockContext.availableCredits === null ? '—' : String(quoteBlockContext.availableCredits)} credits。`
    const lead = quoteBlockContext.leadExpertAlias ?? '律衡'
    const bodyText = isCap
      ? '你本周期的企业共享额度已用完，请联系企业管理员调高你的上限。'
      : isMemberLow
        ? '请联系企业管理员为企业账户充值，或切换其他可用账户。'
        : isNoSeat
          ? '当前管理员账号尚未分配企业共享席位，请前往官网企业控制台指派席位后刷新。'
          : '请前往网站为企业账户充值，充值完成后回到当前会话刷新余额即可运行。'
    return (
      <section
        className="sage-chat-card-l2 sage-quote-card"
        data-quote-state={r}
        data-tone="warning"
        data-ds1-quote-lead={lead}
        aria-label={`企业工作流报价 · ${badgeText}`}
      >
        <div className="sage-chat-card-head">
          <strong><Icon name="clock" size={14} />{` ${lead} · 工作流报价`}</strong>
          <span className="ds1-quote-badge">{badgeText}</span>
        </div>
        <p className="control-note" role="status">{headingText}</p>
        <p className="control-note">{bodyText}</p>
        <div className="ds1-quote-meta">
          <div className="ds1-quote-row">
            <span>当前计费账户</span>
            <strong>{quoteBlockContext.billingAccountName ?? '众妙之门 · 企业'}</strong>
          </div>
          <div className="ds1-quote-row">
            <span>本人角色</span>
            <span>{quoteBlockContext.roleLabel ?? (isCap || isMemberLow ? '成员' : isNoSeat ? '计费管理员（无席位）' : '计费管理员')}</span>
          </div>
          <div className="ds1-quote-row">
            <span>扣费来源</span>
            <span>{quoteBlockContext.billingSource ?? (isCap || isMemberLow ? '优先席位 credits，超出用企业共享 credits' : '从企业共享 credits 扣')}</span>
          </div>
          <div className="ds1-quote-row">
            <span>工作流与本次预计</span>
            <span>{`${quoteBlockContext.workflowTitle} · 需 ${String(quoteBlockContext.requiredCredits)} credits`}</span>
          </div>
          {quoteBlockContext.sharedCapUsed !== undefined && quoteBlockContext.sharedCapTotal !== undefined
            ? <div className="ds1-quote-row">
              <span>本周期企业共享上限</span>
              <span>{`已用 ${String(quoteBlockContext.sharedCapUsed)} / ${String(quoteBlockContext.sharedCapTotal)}`}</span>
            </div>
            : null}
        </div>
        <div className="ds1-quote-actions">
          {isCap || isMemberLow ? (
            <>
              {isMemberLow
                ? <button type="button" className="text-button" onClick={() => {
                  if (onNotifyAdmin !== undefined) {
                    onNotifyAdmin()
                    return
                  }
                  const summary = buildQuoteAdminReminder(quoteBlockContext)
                  void copyAdminReminderText(summary).then(setNotifyNotice)
                }}>提醒管理员加购</button>
                : null}
              <button type="button" className="primary-button" onClick={() => onSwitchPersonal?.()}>切换为个人计费账户</button>
            </>
          ) : (
            <button type="button" className="primary-button" onClick={() => (onOpenWebsiteCredits ?? onOpenBilling)?.()}>
              {isNoSeat ? '前往官网企业控制台 ↗' : '前往官网加购 credits ↗'}
            </button>
          )}
        </div>
        {notifyNotice !== null ? <p className="control-note" role="status" data-notify-admin-status="true">{notifyNotice}</p> : null}
      </section>
    )
  }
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
