import { useEffect, useState, type ReactNode } from 'react'

import type { DesktopUsage } from '../client/client.js'
import type { BillingQuoteBlockContext } from '../../../../domain/billing-account-state.js'
import { quoteStoreWorkflow, startStoreRun } from '../extensions/store-run-client.js'
import type { StoreQuoteFormInput, StoreQuoteView, StoreRunView } from '../extensions/store-run-contract.js'
import { StatusDot } from '../ui/atelier-primitives.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { Icon } from '../ui/icons.js'
import { useBillingFocusHydration } from './session-billing-hydration.js'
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

export interface SessionQuoteClosureInput {
  readonly quote?: StoreQuoteView | null
  readonly quoteInput?: StoreQuoteFormInput | null
  readonly quoteAccountId?: string | null
  readonly activeBillingAccountId?: string | null
  readonly activeBillingAccountLabel?: string
  readonly availableCredits?: number | null
  readonly usage?: DesktopUsage
  readonly cachedFiles?: readonly string[]
  readonly nowMs?: number
  readonly onQuoteUpdated?: (quote: StoreQuoteView) => void
  readonly onRunStarted?: (run: StoreRunView) => void
  readonly onRefreshBilling?: () => void | Promise<void>
  readonly onSwitchAccount?: () => void
  readonly onDefer?: () => void
}

const clockLabel = (iso: string | null | undefined) => {
  const ms = iso ? Date.parse(iso) : NaN
  if (!Number.isFinite(ms)) return iso || '刚刚'
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
const QuoteRows = ({ cls, lCls, rows }: { readonly cls: string; readonly lCls?: string; readonly rows: readonly (readonly [string, ReactNode])[] }) => (
  <div className={`${cls}s`}>{rows.map(([k, v]) => <div key={k} className={cls}>{lCls ? <span className={lCls}>{k}</span> : <span>{k}</span>}{v}</div>)}</div>
)

/** DS3-A05d / DS3-A05e: derives live expired/topup-ready closure contexts from real quote + balance state. */
export function resolveQuoteClosureContexts(i: SessionQuoteClosureInput): {
  readonly expiredContext: SessionQuoteExpiredProps | null
  readonly topupResumeContext: SessionTopupResumeProps | null
} {
  const q = i.quote ?? null
  if (!q) return { expiredContext: null, topupResumeContext: null }
  const now = i.nowMs ?? Date.now()
  const expMs = q.expiresAt ? Date.parse(q.expiresAt) : NaN
  const expired = q.expired === true || (Number.isFinite(expMs) && expMs <= now)
  const acctChanged = i.quoteAccountId != null && i.activeBillingAccountId != null && i.quoteAccountId !== i.activeBillingAccountId
  const cached = i.cachedFiles ?? []
  const u = i.usage?.state === 'read' ? i.usage : undefined
  const avail = i.availableCredits ?? (u ? (u.plan.total > 0 ? u.plan.remaining : u.resources.total > 0 ? u.resources.remaining : null) : null)
  const atQuote = q.funding?.available ?? null
  const req = q.maxCredits
  const acct = i.activeBillingAccountLabel ?? '当前计费账户'
  const title = q.summary || q.workflow
  const requote = async () => {
    const res = await quoteStoreWorkflow({ ...(i.quoteInput ?? {}), workflow: i.quoteInput?.workflow ?? q.workflow })
    if (res.state !== 'read') return { ok: false as const, message: explainRefusal('重新获取报价未完成', res.code) }
    i.onQuoteUpdated?.(res.data)
    return { ok: true as const, quote: res.data, message: `已重新获取报价（最多 ${res.data.maxCredits} credits）。` }
  }
  if (q.blocked && (atQuote === null || atQuote < req) && avail !== null && avail >= req && !acctChanged) {
    return {
      expiredContext: null,
      topupResumeContext: {
        workflowTitle: title,
        topupDeltaCredits: atQuote !== null ? Math.max(0, avail - atQuote) : 0,
        availableCredits: avail,
        requiredCredits: req,
        remainingMinutes: Number.isFinite(expMs) ? Math.max(0, Math.round((expMs - now) / 60_000)) : 30,
        accountLabel: acct,
        estimateDetailLabel: `${req} credits（仅合格交付项扣费）`,
        cachedFiles: cached,
        protectionNote: '不合格项不计费并退回预留；交付后 72 小时内可申诉',
        ...(i.onRefreshBilling ? { onRefreshBalance: i.onRefreshBilling } : {}),
        ...(i.onSwitchAccount ? { onSwitchAccount: i.onSwitchAccount } : {}),
        ...(i.onDefer ? { onReject: i.onDefer } : {}),
        onConfirmAndStart: async () => {
          let qid = q.quoteId
          if (expired) {
            const rq = await requote()
            if (!rq.ok) return { ok: false, message: rq.message }
            qid = rq.quote.quoteId
          }
          const st = await startStoreRun(qid)
          if (st.state !== 'read') return { ok: false, message: explainRefusal('启动运行未完成', st.code) }
          i.onRunStarted?.(st.data)
          return { ok: true, message: '已确认预留并提交运行。' }
        },
      },
    }
  }
  if (expired || acctChanged) {
    return {
      expiredContext: {
        workflowTitle: title,
        generatedAtLabel: Number.isFinite(expMs) ? clockLabel(new Date(expMs - 18e5).toISOString()) : '原报价',
        expiredAtLabel: acctChanged ? '计费账户已变更' : clockLabel(q.expiresAt),
        accountLabel: acct,
        previousEstimateLabel: `${req} credits`,
        latestRulesLabel: '按最新规则库重新核价',
        cachedFiles: cached,
        onRequoteSameAccount: requote,
        ...(i.onSwitchAccount ? { onSwitchAccountAndRequote: i.onSwitchAccount } : {}),
        ...(i.onDefer ? { onDefer: i.onDefer } : {}),
      },
      topupResumeContext: null,
    }
  }
  return { expiredContext: null, topupResumeContext: null }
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

export function evaluateQuoteBalance(usage?: DesktopUsage, est: number | null = null): QuoteBalanceVerdict {
  if (!usage || usage.state !== 'read') return { kind: 'unread', balanceLabel: '当前余额暂未读取（不以 0 充数）', availableNumeric: null, shortfall: null }
  const p = usage.plan.total > 0 ? usage.plan : usage.resources.total > 0 ? usage.resources : null
  if (!p) return { kind: 'unread', balanceLabel: '当前余额暂未披露（不以 0 充数）', availableNumeric: null, shortfall: null }
  const balanceLabel = `当前${usage.plan.total > 0 ? '计划' : '资源'}剩余 ${p.remaining} / ${p.total}`
  const numEst = est !== null && Number.isFinite(est) ? est : null
  if ((numEst !== null && numEst > p.remaining) || (p.remaining <= 0 && (numEst === null || numEst > 0))) {
    return { kind: 'insufficient', balanceLabel, availableNumeric: p.remaining, shortfall: numEst !== null && numEst > p.remaining ? numEst - p.remaining : null }
  }
  return { kind: 'sufficient', balanceLabel, availableNumeric: p.remaining, shortfall: null }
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
  const baseBalance = evaluateQuoteBalance(usage, estimatedCredits)
  const hydration = useBillingFocusHydration(baseBalance.availableNumeric)
  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const est = estimatedCredits !== null && Number.isFinite(estimatedCredits) && estimatedCredits > 0 ? estimatedCredits : null
    window.dispatchEvent(new CustomEvent('sage:active-quote-credits', { detail: { estimatedCredits: est } }))
    return () => {
      window.dispatchEvent(new CustomEvent('sage:active-quote-credits', { detail: { estimatedCredits: null } }))
    }
  }, [estimatedCredits])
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
        className="sage-chat-card-l2 sage-quote-card voucher-card-s2"
        data-quote-state={r}
        data-tone="warning"
        data-ds1-quote-lead={lead}
        aria-label={`企业工作流报价 · ${badgeText}`}
      >
        <div className="sage-chat-card-head">
          <strong><StatusDot tone="warning" /> <Icon name="clock" size={14} />{` ${lead} · 工作流报价`}</strong>
          <span className="ds1-quote-badge">{badgeText}</span>
        </div>
        <p className="control-note" role="status">{headingText}</p>
        <p className="control-note">{bodyText}</p>
        <div className="voucher-finance-well ds1-num">{`${String(quoteBlockContext.requiredCredits)} credits`}</div>
        <div className="ds1-quote-meta">{([
          ['当前计费账户', <strong>{quoteBlockContext.billingAccountName ?? '众妙之门 · 企业'}</strong>],
          ['本人角色', <span>{quoteBlockContext.roleLabel ?? (isCap || isMemberLow ? '成员' : isNoSeat ? '计费管理员（无席位）' : '计费管理员')}</span>],
          ['扣费来源', <span>{quoteBlockContext.billingSource ?? (isCap || isMemberLow ? '优先席位 credits，超出用企业共享 credits' : '从企业共享 credits 扣')}</span>],
          ['工作流与本次预计', <span>{`${quoteBlockContext.workflowTitle} · 需 ${quoteBlockContext.requiredCredits} credits`}</span>],
          ...(quoteBlockContext.sharedCapUsed !== undefined && quoteBlockContext.sharedCapTotal !== undefined
            ? [['本周期企业共享上限', <span>{`已用 ${quoteBlockContext.sharedCapUsed} / ${quoteBlockContext.sharedCapTotal}`}</span>] as const] : []),
        ] as const).map(([k, v]) => <div key={k} className="ds1-quote-row"><span>{k}</span>{v}</div>)}</div>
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
  const hydratedCoversEstimate = hydration.availableCredits !== null
    && ((estimatedCredits !== null && Number.isFinite(estimatedCredits) && hydration.availableCredits >= estimatedCredits)
      || (estimatedCredits === null && hydration.availableCredits > 0))
  const unlockedByHydration = baseBalance.kind === 'insufficient' && hydratedCoversEstimate
  const balance: QuoteBalanceVerdict = unlockedByHydration
    ? {
      kind: 'sufficient',
      balanceLabel: `当前可用 ${String(hydration.availableCredits)} credits`,
      availableNumeric: hydration.availableCredits,
      shortfall: null,
    }
    : baseBalance
  const hydrationToast = hydration.lastToastMessage !== null
    ? <p className="dsh-billing-toast" role="status" data-tone="success">{hydration.lastToastMessage}</p>
    : null

  if (balance.kind === 'insufficient') {
    return (
      <section
        className="sage-chat-card-l2 sage-quote-card voucher-card-s2"
        data-quote-state="insufficient"
        data-tone="danger"
        aria-label="工作流报价余额不足"
      >
        <div className="sage-chat-card-head">
          <strong><StatusDot tone="danger" /> <Icon name="clock" size={14} /> 工作流报价</strong>
          <span className="sage-tone-badge" data-tone="danger">余额不足</span>
        </div>
        <p className="control-note" role="status">
          余额不足，暂无法开始执行{balance.shortfall !== null ? `（还差 ${String(balance.shortfall)}）` : ''}。
        </p>
        {estimatedCredits !== null ? (
          <div className="voucher-finance-well ds1-num">{`${estimatedCredits} credits`}</div>
        ) : null}
        <QuoteRows cls="sage-quote-row" lCls="sage-quote-label" rows={[
          ['工作流', <span>{title}</span>],
          ...(estimatedCredits !== null ? [['预计消耗', <span className="ds1-num">{`${estimatedCredits} credits`}</span>] as const] : []),
          ['当前余额', <span>{balance.balanceLabel}</span>],
          ...(balance.shortfall !== null ? [['还差', <span className="ds1-num">{String(balance.shortfall)}</span>] as const] : []),
        ]} />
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
      className="sage-chat-card-l2 sage-quote-card voucher-card-s2"
      data-quote-state={balance.kind === 'unread' ? 'unread' : unlockedByHydration ? 'sufficient' : 'ready'}
      data-tone="brand"
      aria-label="工作流报价待确认"
    >
      {hydrationToast}
      <div className="sage-chat-card-head">
        <strong><StatusDot tone={balance.kind === 'unread' ? 'warning' : 'success'} /> <Icon name="clock" size={14} /> 需要你确认 · 工作流报价</strong>
        <span className="sage-tone-badge" data-tone="brand">{`报价有效 ${String(validMinutes)} 分钟`}</span>
      </div>
      {estimatedCredits !== null ? (
        <div className="voucher-finance-well ds1-num">{`${estimatedCredits} credits`}</div>
      ) : null}
      <QuoteRows cls="sage-quote-row" lCls="sage-quote-label" rows={[
        ['交付物', <span>{deliverableSummary}</span>],
        ['本次依据', <span>{basisSummary}</span>],
        ['余额状态', <span>{balance.balanceLabel}</span>],
        ...(estimatedCredits !== null ? [['预计消耗', <span className="ds1-num">{`${estimatedCredits} credits`}</span>] as const] : []),
      ]} />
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
