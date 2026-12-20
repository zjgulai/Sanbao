/**
 * Wave F3 (TKT-F3-02 / TKT-F3-03): Cohesive sub-components for generalized Store quote
 * confirmation (`A05 / A05b / DS1-A6a..c`), cancelled partial settlement (`A07b`),
 * 1000-character appeal dialog (`A09`), and tri-state appeal timeline (`A10b`).
 */
import { useState, type ReactNode } from 'react'
import type {
  BillingAccountEntry,
  BillingAccountProjection,
  QuoteBlockReason,
} from '../../../../domain/billing-account-state.js'
import {
  STORE_APPEAL_ISSUE_CATEGORIES,
  STORE_APPEAL_REASON_MAX_LENGTH,
  cancelSettlementSummary,
  isContentReviewWorkflow,
  resolveEffectiveQuoteBlockReason,
  validateAppealInput,
  type StoreAppealIssueCategory,
  type StoreAppealStatus,
  type StoreQuoteView,
  type StoreRunView,
} from './store-run-contract.js'

const ROLE_LABEL: Readonly<Record<BillingAccountEntry['role'], string>> = {
  owner: '所有者',
  admin: '计费管理员',
  member: '成员',
}

function formatCreditsText(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  return `${value.toLocaleString('en-US')} credits`
}

export function StoreQuoteBillingSwitcher({
  projection,
  disabled,
  onSelectAccount,
}: {
  readonly projection: BillingAccountProjection
  readonly disabled?: boolean
  readonly onSelectAccount: (accountId: string) => void
}): ReactNode {
  const [open, setOpen] = useState(false)
  if (projection.accounts.length === 0) return null
  const active = projection.accounts.find((a) => a.accountId === projection.activeBillingAccountId) ?? null
  return (
    <div className="ds1-account-selector" data-testid="store-quote-account-switcher">
      <button
        type="button"
        className={`ds1-account-trigger${disabled === true ? ' ds1-solid-disabled' : ''}`}
        aria-label="报价计费账户切换"
        aria-expanded={open}
        disabled={disabled === true}
        title={disabled === true ? '正在处理请求，稍后可切换计费账户' : undefined}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="ds1-account-trigger-meta">
          <strong>{active === null ? '未选择计费账户' : `${active.displayName} · ${active.planLabel}`}</strong>
          <small className="ds1-num">
            {active === null
              ? '请选择计费主体后自动重算报价'
              : `角色：${ROLE_LABEL[active.role]} · 可用 ${formatCreditsText(active.availableCredits)}`}
          </small>
        </span>
        <span>{open ? '收起' : '切换账户'}</span>
      </button>
      {open ? (
        <div className="ds1-account-popover" role="listbox" aria-label="报价计费账户列表">
          {projection.accounts.map((acc) => {
            const isSelected = acc.accountId === projection.activeBillingAccountId
            const isUnavailable = acc.status !== 'active'
            const statusText = acc.status === 'disabled'
              ? '席位已停用'
              : acc.status === 'expired'
                ? '授权已过期'
                : acc.status === 'frozen'
                  ? '账户已冻结'
                  : isSelected
                    ? '当前计费'
                    : '切换并重算报价'
            return (
              <button
                key={acc.accountId}
                type="button"
                role="option"
                aria-selected={isSelected}
                disabled={isUnavailable}
                title={isUnavailable ? (acc.disabledReason ?? statusText) : undefined}
                className={`ds1-account-option${isSelected ? ' is-active' : ''}${isUnavailable ? ' is-disabled' : ''}`}
                onClick={() => {
                  if (isUnavailable) return
                  setOpen(false)
                  if (!isSelected) onSelectAccount(acc.accountId)
                }}
              >
                <span className="ds1-account-option-copy">
                  <strong>{`${acc.displayName} · ${acc.planLabel}`}</strong>
                  <small className="ds1-num">{`${ROLE_LABEL[acc.role]} · 可用 ${formatCreditsText(acc.availableCredits)}`}</small>
                </span>
                <span className="ds1-num">{statusText}</span>
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

function describeQuoteBlock(
  reason: QuoteBlockReason,
  quote: StoreQuoteView,
): {
  readonly badge: string
  readonly detail: string
  readonly screen: string
} {
  const availableText = quote.funding?.available !== null && quote.funding?.available !== undefined
    ? String(quote.funding.available)
    : '—'
  switch (reason) {
    case 'member_shared_cap_reached':
      return {
        badge: '共享额度用完',
        detail: '你本周期的企业共享额度已用完，请联系企业管理员调高你的上限，或切换为个人计费账户。',
        screen: 'ds1-a6a',
      }
    case 'member_enterprise_balance_insufficient':
      return {
        badge: '企业余额不足',
        detail: `企业账户可用额度不足（需 ${String(quote.maxCredits)} credits，当前可用 ${availableText} credits），请联系企业管理员加购或切换个人计费账户。`,
        screen: 'ds1-a6b',
      }
    case 'admin_enterprise_balance_insufficient':
      return {
        badge: '企业余额不足',
        detail: `企业账户可用额度不足（需 ${String(quote.maxCredits)} credits，当前可用 ${availableText} credits），请前往官网加购 Credits 后重新报价。`,
        screen: 'ds1-a6c',
      }
    case 'enterprise_no_shared_seat':
      return {
        badge: '未分配席位',
        detail: '当前管理员账号尚未分配企业共享席位，请前往官网企业控制台指派席位后刷新。',
        screen: 'ds1-a6c',
      }
    case 'personal_balance_insufficient':
      return {
        badge: '余额不足',
        detail: `当前计费账户可用额度不足（需 ${String(quote.maxCredits)} credits，当前可用 ${availableText} credits），请先加购 Credits 或切换其他计费账户。`,
        screen: 'a05b',
      }
  }
}

export function StoreQuoteConfirmCard({
  quote,
  busy,
  billingAccounts,
  onStart,
  onSelectBillingAccount,
  onOpenWebsite,
}: {
  readonly quote: StoreQuoteView
  readonly busy: boolean
  readonly billingAccounts?: BillingAccountProjection | null
  readonly onStart: (quoteId: string) => void
  readonly onSelectBillingAccount?: (accountId: string) => void
  readonly onOpenWebsite?: (section: 'billing-credits' | 'enterprise-console') => void
}): ReactNode {
  const activeAccount = billingAccounts?.accounts.find((a) => a.accountId === billingAccounts.activeBillingAccountId) ?? null
  const personalFallback = billingAccounts?.accounts.find(
    (a) => a.kind === 'personal' && a.status === 'active' && a.accountId !== billingAccounts.activeBillingAccountId,
  ) ?? null
  const blockReason = resolveEffectiveQuoteBlockReason(quote, activeAccount)
  const unitNoun = isContentReviewWorkflow(quote.workflow) ? '图' : '份'
  const isExpired = quote.expired === true
  const blockMeta = blockReason === null ? null : describeQuoteBlock(blockReason, quote)

  return (
    <div
      className="sage-store-quote__confirm"
      data-testid="store-sentiment-quote-summary"
      data-quote-workflow={quote.workflow}
      data-quote-block-reason={blockReason ?? undefined}
      data-ds1-screen={blockMeta?.screen}
    >
      <p>{quote.summary}</p>
      <p className="ds1-num">
        {quote.beta ? '内测白名单：本次不扣费' : `最多 ${String(quote.maxCredits)} credits`}
        {' · '}
        {`${String(quote.unitPrice)} credits / ${unitNoun}`}
      </p>

      {(quote.trialUnits !== undefined && quote.trialUnits > 0)
        || quote.expiresAt !== undefined
        || quote.funding !== undefined
        || quote.category !== undefined ? (
        <div className="ds1-quote-meta" data-testid="store-quote-meta">
          {quote.category !== undefined && quote.category !== '' ? (
            <div className="ds1-quote-row">
              <span>审核品类</span>
              <strong>{quote.category}</strong>
            </div>
          ) : null}
          {quote.trialUnits !== undefined && quote.trialUnits > 0 ? (
            <div className="ds1-quote-row" data-testid="store-quote-trial-deduction">
              <span>首次免费试用抵扣</span>
              <strong className="ds1-num">
                {`免费抵扣 ${String(quote.trialUnits)} 张${quote.paidUnits !== undefined ? ` · 计费 ${String(quote.paidUnits)} 张` : ''}`}
              </strong>
            </div>
          ) : null}
          {quote.funding !== undefined && quote.funding !== null ? (
            <>
              <div className="ds1-quote-row" data-testid="store-quote-funding">
                <span>当前可用额度</span>
                <span className="ds1-num">{formatCreditsText(quote.funding.available)}</span>
              </div>
              {quote.funding.capUsed !== null && quote.funding.capLimit !== null ? (
                <div className="ds1-quote-row">
                  <span>本周期共享上限</span>
                  <span className="ds1-num">{`已用 ${String(quote.funding.capUsed)} / ${String(quote.funding.capLimit)} credits`}</span>
                </div>
              ) : null}
            </>
          ) : null}
          {quote.expiresAt !== undefined && quote.expiresAt !== null ? (
            <div className="ds1-quote-row" data-testid="store-quote-expiry">
              <span>报价有效期</span>
              <span className="ds1-num">{isExpired ? `已过期（${quote.expiresAt}）` : quote.expiresAt}</span>
            </div>
          ) : null}
        </div>
      ) : null}

      {isExpired ? (
        <p className="control-note" role="status">报价已过期（30 分钟有效），请重新点击「生成报价」。</p>
      ) : null}

      {blockMeta !== null ? (
        <div className="ds1-banner" data-tone="warning" role="status" data-testid="store-quote-block-banner">
          <span className="ds1-banner-copy">
            <strong className="ds1-quote-badge">{blockMeta.badge}</strong>
            {' '}
            {blockMeta.detail}
          </span>
          <div className="ds1-banner-actions">
            {(blockReason === 'member_shared_cap_reached' || blockReason === 'member_enterprise_balance_insufficient')
              && personalFallback !== null
              && onSelectBillingAccount !== undefined ? (
              <button
                type="button"
                className="primary-button"
                disabled={busy}
                onClick={() => onSelectBillingAccount(personalFallback.accountId)}
              >
                切换为个人计费账户
              </button>
            ) : null}
            {blockReason === 'enterprise_no_shared_seat' && onOpenWebsite !== undefined ? (
              <button
                type="button"
                className="primary-button"
                disabled={busy}
                onClick={() => onOpenWebsite('enterprise-console')}
              >
                前往官网企业控制台 ↗
              </button>
            ) : null}
            {(blockReason === 'admin_enterprise_balance_insufficient' || blockReason === 'personal_balance_insufficient')
              && onOpenWebsite !== undefined ? (
              <button
                type="button"
                className="primary-button"
                disabled={busy}
                onClick={() => onOpenWebsite('billing-credits')}
              >
                前往官网加购 Credits ↗
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {quote.blocked && !quote.beta ? (
        <button
          type="button"
          className="plugin-uninstall-locked"
          disabled
          title={blockMeta?.detail ?? '当前计费账户额度不足或尚未满足运行条件'}
        >
          {blockMeta !== null ? blockMeta.badge : '准备中'}
        </button>
      ) : (
        <button
          type="button"
          className={isExpired ? 'plugin-uninstall-locked' : 'primary-button'}
          disabled={busy || isExpired}
          title={isExpired ? '报价已过期，请重新生成报价' : undefined}
          onClick={() => { onStart(quote.quoteId) }}
        >
          确认并开始
        </button>
      )}
    </div>
  )
}

export function StoreCancelSettlementCard({ run }: { readonly run: StoreRunView }): ReactNode {
  const settlement = cancelSettlementSummary(run)
  return (
    <div
      className="ds1-quote-meta sage-store-cancel-settlement"
      role="status"
      data-testid="store-cancel-settlement"
      data-ds1-screen="a07b"
    >
      <strong className="ds1-num" data-testid="store-cancel-settlement-headline">
        {settlement.headline}
      </strong>
      <div className="ds1-quote-row">
        <span>已完成交付</span>
        <span className="ds1-num">{`${String(settlement.deliveredCount)} 张`}</span>
      </div>
      <div className="ds1-quote-row">
        <span>实扣额度</span>
        <span className="ds1-num">{`${String(settlement.chargedCredits)} credits`}</span>
      </div>
      <div className="ds1-quote-row">
        <span>退回未审预留</span>
        <span className="ds1-num">{`${String(settlement.releasedCredits)} credits`}</span>
      </div>
    </div>
  )
}

export function StoreAppealDialog({
  runId,
  busy,
  onSubmit,
  onCancel,
}: {
  readonly runId: string
  readonly busy: boolean
  readonly onSubmit: (runId: string, payload: { readonly reason: string; readonly item: string }) => void
  readonly onCancel: () => void
}): ReactNode {
  const [item, setItem] = useState<StoreAppealIssueCategory>('判定偏差')
  const [reason, setReason] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)

  const charCount = reason.length
  const overLimit = charCount > STORE_APPEAL_REASON_MAX_LENGTH
  const missingOtherReason = item === '其他' && reason.trim() === ''
  const submitBlockedReason = overLimit
    ? `申诉理由不能超过 ${String(STORE_APPEAL_REASON_MAX_LENGTH)} 字。`
    : missingOtherReason
      ? '选择「其他」时必须填写申诉理由。'
      : null

  const handleSubmit = (): void => {
    const verdict = validateAppealInput({ reason, item })
    if (!verdict.ok) {
      setLocalError(verdict.message)
      return
    }
    setLocalError(null)
    onSubmit(runId, { reason: verdict.reason, item: verdict.item })
  }

  return (
    <div className="sage-store-appeal" role="dialog" aria-label="提交申诉" data-testid="store-appeal-dialog">
      <div className="sage-store-appeal__categories" role="radiogroup" aria-label="问题分类">
        {STORE_APPEAL_ISSUE_CATEGORIES.map((category) => (
          <button
            key={category}
            type="button"
            role="radio"
            aria-checked={item === category}
            disabled={busy}
            className={item === category ? 'wf-chip is-active' : 'wf-chip'}
            onClick={() => {
              setItem(category)
              setLocalError(null)
            }}
          >
            {category}
          </button>
        ))}
      </div>
      <label>
        <span>
          {item === '其他' ? '申诉理由（选择「其他」必填）' : '申诉理由'}
        </span>
        <textarea
          aria-label="申诉理由"
          rows={3}
          value={reason}
          disabled={busy}
          placeholder={item === '其他' ? '请具体说明其他争议问题（必填，最多 1000 字）' : '请填写具体问题位置与依据（最多 1000 字）'}
          onChange={(event) => {
            setReason(event.target.value)
            if (localError !== null) setLocalError(null)
          }}
        />
      </label>
      <div className="ds1-quote-row">
        <span className="control-note">提交后 2 个工作日内完成人工复核</span>
        <span
          className="ds1-num"
          data-testid="store-appeal-char-count"
          data-over-limit={overLimit ? 'true' : 'false'}
        >
          {`${String(charCount)} / ${String(STORE_APPEAL_REASON_MAX_LENGTH)}`}
        </span>
      </div>
      {(localError ?? submitBlockedReason) !== null ? (
        <p className="control-note" role="alert" data-testid="store-appeal-validation">
          {localError ?? submitBlockedReason}
        </p>
      ) : null}
      <div className="page-tools">
        <button
          type="button"
          className={overLimit ? 'ds1-solid-disabled' : 'primary-button'}
          disabled={busy || overLimit}
          title={overLimit ? `申诉理由不能超过 ${String(STORE_APPEAL_REASON_MAX_LENGTH)} 字。` : undefined}
          onClick={handleSubmit}
        >
          提交申诉
        </button>
        <button type="button" className="text-button" disabled={busy} onClick={onCancel}>
          取消
        </button>
      </div>
    </div>
  )
}

const APPEAL_STATUS_BADGE: Readonly<Record<StoreAppealStatus, string>> = {
  appealing: '申诉中',
  appeal_approved: '申诉成立 · 已退回额度',
  appeal_rejected: '维持原判',
}

export function StoreAppealTimelineCard({ run }: { readonly run: StoreRunView }): ReactNode {
  const status = run.appeal?.status ?? run.appealStatus ?? null
  if (status === null) return null
  const appeal = run.appeal ?? null
  const refundCredits = appeal?.refundCredits ?? run.refunded ?? 0

  return (
    <section
      className="ds1-quote-meta sage-store-appeal-timeline"
      aria-label="申诉处理进度"
      data-testid="store-appeal-timeline"
      data-appeal-status={status}
      data-ds1-screen="a10b"
    >
      <div className="ds1-quote-row">
        <strong>{`申诉单${appeal?.number ? ` ${appeal.number}` : ''}`}</strong>
        <span className="ds1-quote-badge" data-testid="store-appeal-status-badge">
          {APPEAL_STATUS_BADGE[status]}
        </span>
      </div>
      <ol className="sage-store-appeal-steps">
        <li data-step="submitted" data-complete="true">
          <strong>1. 已提交申诉</strong>
          <p>
            {appeal?.item ? `分类：${appeal.item} · ` : ''}
            {appeal?.reason || '已记录申诉原因'}
          </p>
          {appeal?.createdAt ? <small className="ds1-num">{appeal.createdAt}</small> : null}
        </li>
        <li data-step="reviewing" data-complete="true">
          <strong>2. 平台人工复核</strong>
          <p>{status === 'appealing' ? '正在核对交付结果与规则依据（预计 2 个工作日内答复）。' : '人工复核已完成。'}</p>
        </li>
        <li data-step="decided" data-complete={status === 'appealing' ? 'false' : 'true'}>
          <strong>3. 复核结论</strong>
          {status === 'appealing' ? (
            <p>待裁定</p>
          ) : status === 'appeal_approved' ? (
            <p className="ds1-num">
              {`申诉成立，已退回 ${String(refundCredits)} credits。`}
              {appeal?.decisionReason ? ` 说明：${appeal.decisionReason}` : ''}
            </p>
          ) : (
            <p>
              {`维持原判：${appeal?.decisionReason ? appeal.decisionReason : '经核查原交付结论符合规则标准。'}`}
            </p>
          )}
          {appeal?.decidedAt ? <small className="ds1-num">{appeal.decidedAt}</small> : null}
        </li>
      </ol>
    </section>
  )
}
