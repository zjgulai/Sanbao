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
  type StoreOccurrenceRefInput,
  type StoreOccurrenceReplacementView,
  type StoreQuoteView,
  type StoreRunUnitRowView,
  type StoreRunView,
} from './store-run-contract.js'
export {
  StoreAppealVerdictDualCard,
  StoreInterruptedRetryCard,
  StorePartialDeliveryCard,
  type AppealVerdictViewMode,
  type StoreAppealVerdictDualCardProps,
  type StoreInterruptedCachedUnit,
  type StoreInterruptedRetryCardProps,
  type StorePartialDeliveryCardProps,
  type StorePartialDeliveryUnit,
} from './store-run-closure-cards.js'
export { AppealSupplementModal, type AppealSupplementModalProps } from '../session/appeal-supplement-modal.js'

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

const QUOTE_BLOCK_CONFIG: Readonly<Record<QuoteBlockReason, { readonly badge: string; readonly screen: string; readonly detail: (maxCredits: number, avail: string) => string }>> = {
  member_shared_cap_reached: { badge: '共享额度用完', screen: 'ds1-a6a', detail: () => '你本周期的企业共享额度已用完，请联系企业管理员调高你的上限，或切换为个人计费账户。' },
  member_enterprise_balance_insufficient: { badge: '企业余额不足', screen: 'ds1-a6b', detail: (m, a) => `企业账户可用额度不足（需 ${String(m)} credits，当前可用 ${a} credits），请联系企业管理员加购或切换个人计费账户。` },
  admin_enterprise_balance_insufficient: { badge: '企业余额不足', screen: 'ds1-a6c', detail: (m, a) => `企业账户可用额度不足（需 ${String(m)} credits，当前可用 ${a} credits），请前往官网加购 credits 后重新报价。` },
  enterprise_no_shared_seat: { badge: '未分配席位', screen: 'ds1-a6c', detail: () => '当前管理员账号尚未分配企业共享席位，请前往官网企业控制台指派席位后刷新。' },
  personal_balance_insufficient: { badge: '余额不足', screen: 'a05b', detail: (m, a) => `当前计费账户可用额度不足（需 ${String(m)} credits，当前可用 ${a} credits），请先加购 credits 或切换其他计费账户。` },
}

function describeQuoteBlock(reason: QuoteBlockReason, quote: StoreQuoteView) {
  const availableText = quote.funding?.available != null ? String(quote.funding.available) : '—'
  const cfg = QUOTE_BLOCK_CONFIG[reason]
  return { badge: cfg.badge, detail: cfg.detail(quote.maxCredits, availableText), screen: cfg.screen }
}

export function StoreQuoteConfirmCard({
  quote,
  busy,
  billingAccounts,
  onStart,
  onRequoteSameAccount,
  onSelectBillingAccount,
  onOpenWebsite,
}: {
  readonly quote: StoreQuoteView
  readonly busy: boolean
  readonly billingAccounts?: BillingAccountProjection | null
  readonly onStart: (quoteId: string) => void
  readonly onRequoteSameAccount?: () => void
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
        <div className="u3-tone-strip" data-tone="warning" role="status">
          <span>原报价已过期（超过 30 分钟未确认，原预留已释放）</span>
          {onRequoteSameAccount !== undefined ? (
            <button
              type="button"
              className={busy ? 'primary-button ds1-solid-disabled' : 'primary-button'}
              disabled={busy}
              onClick={onRequoteSameAccount}
            >
              {busy ? '提交中…' : '按原账户重新获取报价'}
            </button>
          ) : null}
        </div>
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
                前往官网加购 credits ↗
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

export function StoreAppealTimelineCard({
  run,
  onOpenSupplement,
  onOpenRefundLedger,
}: {
  readonly run: StoreRunView
  readonly onOpenSupplement?: () => void
  readonly onOpenRefundLedger?: () => void
}): ReactNode {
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
      {status === 'appealing' && onOpenSupplement !== undefined ? (
        <div className="page-tools">
          <button type="button" className="sg-button sg-button-secondary" data-testid="store-appeal-supplement-btn" onClick={onOpenSupplement}>
            补充材料
          </button>
        </div>
      ) : null}
      {status === 'appeal_approved' && onOpenRefundLedger !== undefined ? (
        <div className="page-tools">
          <button type="button" className="text-button" onClick={onOpenRefundLedger}>
            查看退款流水（A13b）
          </button>
        </div>
      ) : null}
    </section>
  )
}

const VERDICT_BADGE_LABEL: Readonly<Record<StoreRunUnitRowView['verdictBadge'], string>> = {
  not_compliant: '不符合',
  cannot_judge: '无法判断·未计费',
  compliant: '符合',
  in_progress: '审核中',
}

export interface StoreOccurrenceReplacementRequest {
  readonly runId: string
  readonly proposalId: string
  readonly filePath: string
  readonly revisionId: string
  readonly replacementText: string
  readonly ruleCitation?: string
  readonly occurrenceRefs: readonly StoreOccurrenceRefInput[]
}

export function StoreContentReviewAuditCard({
  run,
  busy,
  replacements,
  onExportAuditXlsx,
  onApplyReplacement,
  onConfirmReplacement,
}: {
  readonly run: StoreRunView
  readonly busy: boolean
  readonly replacements?: Readonly<Record<string, StoreOccurrenceReplacementView>>
  readonly onExportAuditXlsx?: (runId: string) => void
  readonly onApplyReplacement?: (input: StoreOccurrenceReplacementRequest) => void
  readonly onConfirmReplacement?: (draftId: string, expectedRevisionId: string) => void
}): ReactNode {
  const unitRows = run.unitRows ?? []
  const auditWorkspaceFile = run.workspaceFiles?.find((f) => f.kind === 'audit_xlsx') ?? null
  const notCompliantTotal = unitRows.reduce((acc, row) => acc + row.counts.notCompliant, 0)
  const cannotJudgeUnits = unitRows.filter((row) => !row.billable || row.verdictBadge === 'cannot_judge').length
  const compliantUnits = unitRows.filter((row) => row.verdictBadge === 'compliant').length

  return (
    <section
      className="ds1-quote-meta sage-store-content-audit"
      aria-label="内容合规审核结论"
      data-testid="store-content-review-audit"
      data-ds1-screen="23-a08"
    >
      <div className="ds1-quote-row">
        <strong>审核结论明细</strong>
        <span className="ds1-num">
          {`共 ${String(unitRows.length)} 张 · 不符合 ${String(notCompliantTotal)} 条 · 无法判断·未计费 ${String(cannotJudgeUnits)} 张 · 符合 ${String(compliantUnits)} 张`}
        </span>
      </div>
      <div className="page-tools">
        {onExportAuditXlsx !== undefined ? (
          <button
            type="button"
            className="primary-button"
            data-testid="store-export-audit-xlsx-btn"
            disabled={busy}
            onClick={() => onExportAuditXlsx(run.runId)}
          >
            导出 Excel 审核汇总 (.xlsx)
          </button>
        ) : null}
        {run.summaryCsv?.zh ? (
          <a className="text-button" href={run.summaryCsv.zh} download={`audit-summary-${run.runId}.csv`}>
            下载云端汇总 CSV
          </a>
        ) : null}
        {auditWorkspaceFile !== null ? (
          <small className="ds1-num" data-testid="store-audit-xlsx-workspace-path">
            {`工作区文件：${auditWorkspaceFile.relativePath}`}
          </small>
        ) : null}
      </div>

      {unitRows.length > 0 ? (
        <ul className="workspace-list" aria-label="逐图审核结论列表">
          {unitRows.map((unit) => (
            <li
              key={unit.unitId}
              className="matter-row"
              data-testid={`store-audit-unit-${String(unit.position)}`}
              data-verdict={unit.verdictBadge}
            >
              <div className="ds1-quote-row">
                <strong>{`#${String(unit.position)} · ${unit.filename}`}</strong>
                <span className="ds1-quote-badge" data-verdict={unit.verdictBadge}>
                  {VERDICT_BADGE_LABEL[unit.verdictBadge]}
                  {unit.free ? ' · 免费试用' : ''}
                </span>
              </div>
              {unit.items.length === 0 ? (
                <p className="control-note">
                  {!unit.billable || unit.verdictBadge === 'cannot_judge'
                    ? (unit.reason || '画面无有效可审文字或主体，本次按无法判断·未计费结算。')
                    : '未检出违规风险条目。'}
                </p>
              ) : (
                <ul className="workspace-list" aria-label={`${unit.filename} 审核条目`}>
                  {unit.items.map((item) => {
                    const proposalId = `${unit.unitId}-${item.itemNo}`
                    const itemVerdictLabel = item.verdict === 'not_compliant'
                      ? '不符合'
                      : item.verdict === 'cannot_judge' || !unit.billable
                        ? '无法判断·未计费'
                        : '符合'
                    const canReplace = item.location.kind === 'text_span'
                      && item.location.filePath !== ''
                      && item.location.revisionId !== ''
                      && item.location.startLine !== null
                      && item.location.quote !== ''
                      && onApplyReplacement !== undefined
                    const replacement = replacements?.[proposalId]
                    const isConfirmed = replacement !== undefined
                      && replacement.status === 'confirmed'
                      && replacement.newRevisionId !== null
                      && replacement.newRevisionId !== replacement.basedRevisionId

                    return (
                      <li key={proposalId} data-testid={`store-audit-item-${proposalId}`} data-verdict={item.verdict}>
                        <div className="ds1-quote-row">
                          <span>
                            <strong>{`[${itemVerdictLabel}] ${item.categoryLabelZh}`}</strong>
                            {item.ruleCode !== '' ? ` · ${item.ruleCode}` : ''}
                          </span>
                          {item.location.quote !== '' ? (
                            <small>{`原文：${item.location.quote}`}</small>
                          ) : item.location.region !== '' ? (
                            <small>{`画面：${item.location.region}`}</small>
                          ) : null}
                        </div>
                        {item.explanationZh !== '' ? <p>{item.explanationZh}</p> : null}
                        {item.suggestionZh !== '' ? <p className="control-note">{`建议：${item.suggestionZh}`}</p> : null}
                        {canReplace ? (
                          <div className="page-tools">
                            <button
                              type="button"
                              className="sg-button"
                              data-testid={`store-submit-occurrence-replace-${proposalId}`}
                              disabled={busy || isConfirmed}
                              onClick={() => {
                                const startLine = item.location.startLine!
                                onApplyReplacement({
                                  runId: run.runId,
                                  proposalId,
                                  filePath: item.location.filePath,
                                  revisionId: item.location.revisionId,
                                  replacementText: item.suggestionZh || '合规表述',
                                  ...(item.ruleCode !== '' ? { ruleCitation: item.ruleCode } : {}),
                                  occurrenceRefs: [{
                                    filePath: item.location.filePath,
                                    revisionId: item.location.revisionId,
                                    startLine,
                                    endLine: item.location.endLine ?? startLine,
                                    exactQuote: item.location.quote,
                                  }],
                                })
                              }}
                            >
                              提交定位替换
                            </button>
                            {replacement !== undefined ? (
                              isConfirmed ? (
                                <span
                                  className="wf-status-pill"
                                  data-tone="ok"
                                  data-replacement-state="confirmed"
                                  data-testid={`store-replacement-status-${proposalId}`}
                                >
                                  {`已核定写回 · ${replacement.newRevisionId}`}
                                </span>
                              ) : (
                                <>
                                  <span
                                    className="ds1-quote-badge"
                                    data-tone="warning"
                                    data-replacement-state="awaiting_revision_receipt"
                                    data-testid={`store-replacement-status-${proposalId}`}
                                  >
                                    {`状态待核定（基线 ${replacement.basedRevisionId}）`}
                                  </span>
                                  {onConfirmReplacement !== undefined ? (
                                    <button
                                      type="button"
                                      className="text-button"
                                      data-testid={`store-confirm-occurrence-replace-${proposalId}`}
                                      disabled={busy}
                                      onClick={() => onConfirmReplacement(replacement.draftId, replacement.basedRevisionId)}
                                    >
                                      确认核定写回
                                    </button>
                                  ) : null}
                                </>
                              )
                            ) : null}
                          </div>
                        ) : null}
                      </li>
                    )
                  })}
                </ul>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}
