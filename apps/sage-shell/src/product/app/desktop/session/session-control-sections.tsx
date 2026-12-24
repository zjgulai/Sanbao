import { useRef, useState, type ReactNode } from 'react'
import { Icon } from '../ui/icons.js'
import { approvalWarningCopy, formatModelQueueRetry, toolVerb } from './session-copy.js'
import { describeControlRefusal, type SessionControlResult } from './session-controls.js'
import type { DesktopApprovalGrantScope, DesktopApprovals, DesktopClarificationAnswer, DesktopClarifications, DesktopModelQueue, DesktopToolResultField, DesktopToolResults } from './session.js'
import { describeReasonFamily, explainRefusal } from '../ui/reason-copy.js'
import { summarizeApprovalRisk } from '../../../experts/expert-tool-policy.js'
import { classifyMcpToolClass } from '../../../../base/mcp-tool-classifier.js'
import { toolEffect } from '../../../../domain/tool-authorization.js'
import { KeyboardApprovalDock, type DryRunFinancialDiffItem } from './keyboard-approval-dock.js'
import { extractApprovalDiffLines } from './session-action-dock-helpers.js'
import { KnowledgeCoverageSection, type KnowledgeCoverageView } from './KnowledgeCoverageSection.js'

function formatDelayMs(ms: number): string {
  return ms % 1000 === 0 ? `${ms / 1000}s` : `${(ms / 1000).toFixed(1)}s`
}

// Sanbao src/pages/SessionPage.tsx:78–86: transcript structure only, without observation-driven content.
/** ADR-0313 (S03): the external-authorization wait cards — an answer is never approval-by-UI:
 *  the button posts the real action and echoes the service's receipt verbatim — a recorded but
 *  unconfirmed receipt ('unknown') is named as such, never as a confirmed decision. A button
 *  exists only when its own handler is wired (a display-only consumer gets no dead controls). */
const APPROVAL_RECEIPT_LABEL: Readonly<Record<'accepted' | 'effective' | 'lapsed' | 'unknown' | 'pending_verification', string>> = {
  accepted: '已提交（等待服务生效证据，不等于已生效）',
  pending_verification: '状态待核定（未获版本回执前不标记为已生效）',
  effective: '已生效',
  lapsed: '已失效（需重新发起请求）',
  unknown: '结果未知（已记录，待核对，不自动重试）',
}
const APPROVAL_OUTCOME_LABEL: Readonly<Record<'allowed-once' | 'rejected' | 'withdrawn', string>> = {
  'allowed-once': '允许一次', rejected: '拒绝', withdrawn: '已撤回',
}

const APPROVAL_GRANT_SCOPE_LABEL: Readonly<Record<'matter' | 'workspace' | 'connector', string>> = {
  matter: '本任务内', workspace: '本工作区内', connector: '连接器',
}
const CONNECTOR_TOOL_CLASS_LABEL: Readonly<Record<'readonly' | 'feedback' | 'write' | 'all', string>> = {
  readonly: '只读检索', feedback: '反馈回执', write: '写操作', all: '全部工具',
}
const APPROVAL_GRANT_HOURS: readonly { readonly hours: number, readonly label: string }[] = [
  { hours: 24, label: '24 小时' }, { hours: 168, label: '7 天' }, { hours: 720, label: '30 天' },
]
/** Display hint only — the same `mcp__<id>__*` rule the main-side ledger re-validates
 *  authoritatively before any grant registers. */
const approvalConnectorHint = (toolName: string): string | null => {
  const parts = toolName.split('__')
  return parts.length >= 3 && parts[0] === 'mcp' && parts[1] !== undefined && parts[1] !== '' ? parts[1] : null
}

interface ApprovalGrantDraft { readonly tier: 'once' | 'matter' | 'workspace' | 'connector', readonly hours: number, readonly connector: boolean }
const APPROVAL_GRANT_DRAFT_DEFAULT: ApprovalGrantDraft = { tier: 'once', hours: 24, connector: false }

/** W8-B: one pending approval wait as a standalone card — the same markup the section renders,
 *  extracted so the in-flow turn stream can place the wait at the tool call it guards. Draft
 *  state is per-card (a card unmounting mid-answer loses only its own unsent picker). */
export function ApprovalPendingCard({ card, onAnswer, onWithdraw, matterRef, workspaceRoot }: {
  readonly card: DesktopApprovals['pending'][number]
  readonly onAnswer?: (requestId: string, outcome: 'allowed-once' | 'rejected', grantScopes?: readonly DesktopApprovalGrantScope[], capabilityLease?: boolean) => Promise<SessionControlResult>
  readonly onWithdraw?: (requestId: string) => Promise<SessionControlResult>
  readonly matterRef?: string
  readonly workspaceRoot?: string
}): ReactNode {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const inFlightRef = useRef(false)
  const [draft, setDraft] = useState<ApprovalGrantDraft>(APPROVAL_GRANT_DRAFT_DEFAULT)
  const connectorId = approvalConnectorHint(card.toolName)
  const mcpToolClass = connectorId !== null ? classifyMcpToolClass(card.toolName) : null
  const canStandConnectorGrant = connectorId !== null && (mcpToolClass === 'readonly' || mcpToolClass === 'feedback')
  const scopesFor = (): readonly DesktopApprovalGrantScope[] | undefined => {
    if (mcpToolClass === 'write' || draft.tier === 'once') return undefined
    const expiresAt = new Date(Date.now() + draft.hours * 3_600_000).toISOString()
    const scopes: DesktopApprovalGrantScope[] = []
    if (draft.tier === 'matter' && matterRef !== undefined) scopes.push({ scope: 'matter', ref: matterRef, allowedOnce: false, expiresAt })
    if (draft.tier === 'workspace' && workspaceRoot !== undefined) scopes.push({ scope: 'workspace', ref: workspaceRoot, allowedOnce: false, expiresAt })
    if ((draft.tier === 'connector' || draft.connector) && canStandConnectorGrant) {
      scopes.push({ scope: 'connector', ref: connectorId, allowedOnce: false, expiresAt, toolClass: mcpToolClass })
    }
    return scopes.length === 0 ? undefined : scopes
  }
  const run = (action: () => Promise<SessionControlResult>, recorded: string) => {
    if (inFlightRef.current || busy) return
    inFlightRef.current = true
    setBusy(true)
    void action().then((result) => {
      setNote(!result.ok
        ? describeControlRefusal(result.code) ?? explainRefusal('未受理', result.code ?? 'unknown')
        : result.receiptState === 'unknown'
          ? '结果未知（已记录，待核对，不自动重试）。'
          : recorded)
    }).finally(() => {
      inFlightRef.current = false
      setBusy(false)
    })
  }
  const risk = summarizeApprovalRisk(card.toolName, card.reason)
  // X-C02 (ADR-0546 D11): the card head speaks the business verb; the raw tool name moves to
  // data-approval-tool for the tech-detail path. Cost estimates speak usage ranges, not tokens.
  // The policy summary's 「工具 X」 prefix is a raw-name carrier — strip it here (the policy
  // file is outside this ticket's allowlist); the verb line replaces it in the default view.
  const summaryBody = risk.targetSummary.replace(/^工具 \S+\s*/u, '')
  const estimateCopy = risk.riskLevel === 'high'
    ? '预计影响与范围：可能修改店铺数据或运行本机操作 · 用量较大'
    : risk.riskLevel === 'medium'
      ? '预计影响与范围：单次文件或连接器操作 · 用量中等'
      : '预计影响与范围：只读查看或检索 · 用量较小'
  const keyboardDiffs: readonly DryRunFinancialDiffItem[] = extractApprovalDiffLines(card.reason).map((line, index) => ({
    label: `变更 ${String(index + 1)}`,
    beforeText: line.kind === 'add' ? '（无）' : line.text,
    afterText: line.kind === 'del' ? '（无）' : line.text,
    deltaText: line.kind === 'del' ? '删除' : line.kind === 'add' ? '新增' : '调整',
    severity: line.kind === 'del' ? 'danger' as const : line.kind === 'add' ? 'normal' as const : 'warn' as const,
  }))
  return <div className="approval-card" data-risk-level={risk.riskLevel} data-approval-tool={card.toolName}>
    <div className="approval-card-head">
      <span className="approval-tool">{toolVerb(card.toolName)}</span>
      <span className="control-item-badge" data-risk={risk.riskLevel}>{risk.badgeLabel}</span>
    </div>
    <p className="page-note approval-risk-summary">{summaryBody === '' ? `${toolVerb(card.toolName)} · 需要你确认` : summaryBody}</p>
    <details className="approval-estimate-details">
      <summary aria-label={`查看执行范围与消耗估算 ${card.toolName}`}>范围与估算</summary>
      <div className="approval-estimate-box" role="region" aria-label="授权范围与消耗估算详情">
        <small className="page-note">{estimateCopy}</small>
        {workspaceRoot !== undefined ? <small className="page-note">{`受控工作区边界：${workspaceRoot}`}</small> : null}
      </div>
    </details>
    {card.reason !== null ? <p className="approval-reason">{card.reason}</p> : null}
    {onAnswer !== undefined && mcpToolClass === 'write'
      ? <p className="sg-approval-tier-note" data-mcp-tool-class="write">该连接器写操作仅支持单次确认，不可记住为长期自动放行。</p>
      : onAnswer !== undefined && (matterRef !== undefined || workspaceRoot !== undefined || canStandConnectorGrant)
        ? <div className="approval-grant-picker" data-approval-grant-picker={card.requestId}>
          <label className="approval-grant-option"><input type="radio" name={`approval-grant-${card.requestId}`} checked={draft.tier === 'once'} onChange={() => setDraft({ ...draft, tier: 'once' })} />仅本次</label>
          {canStandConnectorGrant
            ? <label className="approval-grant-option"><input type="radio" name={`approval-grant-${card.requestId}`} checked={draft.tier === 'connector'} onChange={() => setDraft({ ...draft, tier: 'connector', connector: false })} />{mcpToolClass === 'readonly' ? '记住本连接器全部只读检索工具' : '记住本连接器反馈回执工具'}</label>
            : null}
          {matterRef !== undefined
            ? <label className="approval-grant-option"><input type="radio" name={`approval-grant-${card.requestId}`} checked={draft.tier === 'matter'} onChange={() => setDraft({ ...draft, tier: 'matter' })} />本任务内总是允许</label>
            : null}
          {workspaceRoot !== undefined
            ? <label className="approval-grant-option"><input type="radio" name={`approval-grant-${card.requestId}`} checked={draft.tier === 'workspace'} onChange={() => setDraft({ ...draft, tier: 'workspace' })} />本工作区内总是允许</label>
            : null}
          {draft.tier !== 'once'
            ? <select className="approval-grant-hours" aria-label="授权有效期" value={draft.hours}
              onChange={(event) => setDraft({ ...draft, hours: Number(event.currentTarget.value) })}>
              {APPROVAL_GRANT_HOURS.map((option) => <option key={option.hours} value={option.hours}>{option.label}</option>)}
            </select>
            : null}
          {draft.tier !== 'once' && draft.tier !== 'connector' && canStandConnectorGrant
            ? <label className="approval-grant-option"><input type="checkbox" checked={draft.connector}
              onChange={(event) => setDraft({ ...draft, connector: event.currentTarget.checked })} />同时允许 {connectorId} {CONNECTOR_TOOL_CLASS_LABEL[mcpToolClass]}</label>
            : null}
        </div>
        : null}
    <div className="approval-actions">
      {onAnswer !== undefined
        ? <>
          <button type="button" className="primary-button" aria-label={`${draft.tier === 'once' ? '允许一次' : '允许并总是允许'} ${card.toolName}`} disabled={busy}
            onClick={() => run(() => onAnswer(card.requestId, 'allowed-once', scopesFor()), '已提交并等待服务记录。')}>{draft.tier === 'once' ? '允许一次' : '允许并总是允许'}</button>
          <button type="button" className="text-button danger-button" aria-label={`拒绝 ${card.toolName}`} disabled={busy}
            onClick={() => run(() => onAnswer(card.requestId, 'rejected'), '已提交并等待服务记录。')}>拒绝</button>
        </>
        : null}
      {card.withdrawable && onWithdraw !== undefined
        ? <button type="button" className="text-button" disabled={busy} aria-label={`撤回等待 ${card.toolName}`}
          onClick={() => run(() => onWithdraw(card.requestId), '已撤回等待。')}>撤回等待</button>
        : null}
    </div>
    {onAnswer !== undefined
      ? <div className="sg-keyboard-approval-slot" data-keyboard-approval-dock="true">
        <KeyboardApprovalDock
          title={`${toolVerb(card.toolName)} · ${risk.badgeLabel}`}
          summaryText={summaryBody === '' ? `${toolVerb(card.toolName)} · 需要你确认` : summaryBody}
          scopeLabels={{ matterLabel: matterRef ?? '当前任务', productLabel: connectorId ?? '本地', actionLabel: toolVerb(card.toolName), workspaceLabel: workspaceRoot ?? '当前工作区' }}
          destructiveHint={risk.riskLevel === 'high' || toolEffect(card.toolName) === 'destructive'}
          turnTainted={card.turnTainted === true}
          dryRunDiffs={keyboardDiffs}
          disabled={busy}
          onApproveOnce={() => run(() => onAnswer(card.requestId, 'allowed-once', undefined), '已提交并等待服务记录。')}
          onApproveWith30mLease={() => run(() => onAnswer(card.requestId, 'allowed-once', undefined, true), '已提交并等待服务记录。')}
          onReject={() => run(() => onAnswer(card.requestId, 'rejected'), '已提交并等待服务记录。')}
        />
      </div>
      : null}
    {note !== '' ? <p className="approval-note" role="status">{note}</p> : null}
  </div>
}

/** W8-B: the section's own render-worthiness as a named fact — the pending strip asks the same
 *  question the section asks before it returns null, so an emptied strip never leaves a stray
 *  border. Keep this predicate and the section's early returns in lockstep. */
export function approvalsSectionHasContent(approvals: DesktopApprovals): boolean {
  if (approvals.state === 'unavailable') return true
  if (approvals.state !== 'read') return false
  return approvals.pending.length > 0
    || (approvals.lapsed?.length ?? 0) > 0
    || (approvals.receipts?.length ?? 0) > 0
    || (approvals.activeGrants?.length ?? 0) > 0
    || approvals.partialWarning != null
}

export function ApprovalsSection({ approvals, onAnswer, onWithdraw, onRevokeGrant, matterRef, workspaceRoot }: {
  readonly approvals: DesktopApprovals
  readonly onAnswer?: (requestId: string, outcome: 'allowed-once' | 'rejected', grantScopes?: readonly DesktopApprovalGrantScope[], capabilityLease?: boolean) => Promise<SessionControlResult>
  readonly onWithdraw?: (requestId: string) => Promise<SessionControlResult>
  readonly onRevokeGrant?: (grantId: string) => Promise<SessionControlResult>
  /** B03: the session's own matter/workspace facts — absent means only 仅本次 is offered. */
  readonly matterRef?: string
  readonly workspaceRoot?: string
}): ReactNode {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const inFlightRef = useRef(false)
  if (approvals.state === 'unavailable') {
    return <section className="approvals-section" aria-label="外部授权等待" data-approvals-state="unavailable">
      <strong>外部授权等待</strong>
      <p className="control-note" role="status" data-reason={approvals.code ?? 'approvals-unavailable'}>
        等待项暂时读不出来——不据此断言没有待批准的操作。
      </p>
    </section>
  }
  const lapsed = approvals.lapsed ?? []
  const receipts = approvals.receipts ?? []
  const grants = approvals.activeGrants ?? []
  const warning = approvals.partialWarning ?? null
  if (!approvalsSectionHasContent(approvals)) return null
  const run = (action: () => Promise<SessionControlResult>, recorded: string) => {
    if (inFlightRef.current || busy) return
    inFlightRef.current = true
    setBusy(true)
    void action().then((result) => {
      setNote(!result.ok
        ? describeControlRefusal(result.code) ?? explainRefusal('未受理', result.code ?? 'unknown')
        : result.receiptState === 'unknown'
          ? '结果未知（已记录，待核对，不自动重试）。'
          : recorded)
    }).finally(() => {
      inFlightRef.current = false
      setBusy(false)
    })
  }
  return <section className="approvals-section" aria-label="外部授权等待">
    {approvals.pending.length > 0 ? <strong>等待授权的操作（{approvals.pending.length}）</strong> : <strong>外部授权记录</strong>}
    {approvals.pending.map((card) => <ApprovalPendingCard key={card.requestId} card={card}
      {...(onAnswer === undefined ? {} : { onAnswer })}
      {...(onWithdraw === undefined ? {} : { onWithdraw })}
      {...(matterRef === undefined ? {} : { matterRef })}
      {...(workspaceRoot === undefined ? {} : { workspaceRoot })} />)}
    {grants.length > 0 ? <>
      <strong>已记录的授权（{grants.length}）</strong>
      {grants.map((grant) => <p className="control-note" key={grant.grantId} data-approval-grant={grant.scope}>
        {APPROVAL_GRANT_SCOPE_LABEL[grant.scope]}{grant.scope === 'connector' ? ` ${grant.ref}${grant.toolClass !== undefined ? `（${CONNECTOR_TOOL_CLASS_LABEL[grant.toolClass]}）` : ''}` : grant.scope === 'workspace' ? ` ${grant.ref.split('/').filter((part) => part !== '').pop() ?? grant.ref}` : ''} · {grant.allowedOnce ? '仅一次' : grant.expiresAt !== null ? `至 ${grant.expiresAt.slice(0, 10)}` : '撤销前有效'}
        {onRevokeGrant !== undefined
          ? <> <button type="button" className="text-button" disabled={busy} aria-label={`撤销授权 ${APPROVAL_GRANT_SCOPE_LABEL[grant.scope]}`}
            onClick={() => run(() => onRevokeGrant(grant.grantId), '已撤销该授权。')}>撤销</button></>
          : null}
      </p>)}
    </> : null}
    {lapsed.map((item) => <p className="control-note" key={`lapsed:${item.requestId}`} title={item.requestId} data-approval-lapsed={item.lapse}>
      {item.toolName} · 已失效（{item.lapse === 'stopped' ? '会话暂停' : '等待已离开'}）
    </p>)}
    {receipts.map((receipt) => <p className="control-note" key={`receipt:${receipt.requestId}`} title={receipt.requestId} data-approval-receipt={receipt.state}>
      审批回执{receipt.outcome !== null ? ` · ${APPROVAL_OUTCOME_LABEL[receipt.outcome]}` : ''}{receipt.via === 'grant' ? ' · 范围自动放行' : receipt.via === 'remote-im' ? ' · 远程审批放行' : ''} · {APPROVAL_RECEIPT_LABEL[receipt.state]}{receipt.code !== null ? `：${describeReasonFamily(receipt.code)}` : ''}
    </p>)}
    {warning !== null ? <p className="control-note" role="status" data-approval-warning={warning}>{approvalWarningCopy(approvals.pending.length > 0)}</p> : null}
    {note !== '' ? <p className="approval-note" role="status">{note}</p> : null}
  </section>
}

const CLARIFICATION_REFUSAL: Readonly<Record<string, string>> = {
  'clarification-paused': '会话已暂停：停止可能已中止该提问——回答不会送达；继续会话后再回答。',
  'clarification-not-pending': '该提问已不在等待中（可能已中止或已被处理）：未提交，不给重试。',
  'clarification-answer-invalid': '回答不完整或不在候选项内：每个问题至少选一项或填自定义（两者同权）。',
}

const CLARIFICATION_RECEIPT_LABEL: Readonly<Record<'accepted' | 'effective' | 'aborted' | 'unknown', string>> = {
  accepted: '已接收（等待生效）',
  effective: '已生效',
  aborted: '已中止（停止可能已中止该提问；回答不会送达）',
  unknown: '结果未知（已记录，待核对，不自动重试）',
}

/** W8-B: one pending clarification wait as a standalone card — extracted so the in-flow turn
 *  stream can place the question at the `ask_user_question` call that raised it. Draft state
 *  is per-card (keyed by questionId inside the card's own instance). */
export function ClarificationPendingCard({ card, onAnswer }: {
  readonly card: DesktopClarifications['pending'][number]
  readonly onAnswer?: (requestId: string, answers: readonly DesktopClarificationAnswer[]) => Promise<SessionControlResult>
}): ReactNode {
  const [drafts, setDrafts] = useState<Record<string, { readonly selected: readonly string[]; readonly custom: string; readonly customOpen: boolean }>>({})
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const stateOf = (questionId: string) => drafts[questionId] ?? { selected: [], custom: '', customOpen: false }
  const update = (questionId: string, patch: Partial<{ readonly selected: readonly string[]; readonly custom: string; readonly customOpen: boolean }>) => {
    const current = stateOf(questionId)
    setDrafts((previous) => ({ ...previous, [questionId]: { ...current, ...patch } }))
  }
  const toggleOption = (questionId: string, label: string, multiSelect: boolean) => {
    const current = stateOf(questionId)
    const nextSelected = multiSelect
      ? (current.selected.includes(label) ? current.selected.filter((item) => item !== label) : [...current.selected, label])
      : (current.selected[0] === label ? [] : [label])
    update(questionId, { selected: nextSelected })
  }
  const submit = () => {
    if (onAnswer === undefined || busy) return
    const answers: DesktopClarificationAnswer[] = card.questions.map((question) => {
      const current = stateOf(question.questionId)
      const trimmed = current.custom.trim()
      return trimmed === ''
        ? { questionId: question.questionId, selected: current.selected }
        : { questionId: question.questionId, selected: current.selected, custom: trimmed }
    })
    setBusy(true)
    void onAnswer(card.requestId, answers).then((result) => {
      setBusy(false)
      setNote(!result.ok
        ? (result.code !== null ? CLARIFICATION_REFUSAL[result.code] : undefined)
          ?? describeControlRefusal(result.code)
          ?? explainRefusal('回答提交失败', result.code ?? '未知', '：未确认送达，请核对。')
        : result.receiptState === 'unknown'
          ? '结果未知（已记录，待核对，不自动重试）。'
          : '已提交并等待服务记录。')
    })
  }
  const answeredAll = card.questions.every((question) => {
    const current = stateOf(question.questionId)
    return current.selected.length > 0 || current.custom.trim() !== ''
  })
  const singleApproveLabel = card.questions.length === 1 ? card.questions[0]?.approveLabel ?? null : null
  const submitLabel = singleApproveLabel !== null && singleApproveLabel.trim() !== '' ? singleApproveLabel : '发送答案'
  return <div className="clarification-card" data-clarification-request={card.requestId}>
    <div className="clarification-heading">
      <Icon name="chat" size={16} />
      <strong>{card.questions.length > 1 ? `${card.questions.length} 个问题` : '需要你的选择'}</strong>
    </div>
    {card.questions.map((question) => {
      const current = stateOf(question.questionId)
      return <div className="clarification-question" key={question.questionId}>
        {question.header !== null ? <span className="clarification-header">{question.header}</span> : null}
        <p className="clarification-prompt">{question.question}</p>
        {question.detail !== null ? <small className="clarification-detail">{question.detail}</small> : null}
        <div className="clarification-options">
          {question.options.map((option, index) => {
            const badge = String.fromCharCode(65 + (index % 26))
            const selected = current.selected.includes(option.label)
            return onAnswer !== undefined
              ? <button key={option.label} type="button"
                className={selected ? 'clarification-option selected' : 'clarification-option'}
                aria-label={`选择 ${option.label}`} aria-pressed={selected}
                onClick={() => toggleOption(question.questionId, option.label, question.multiSelect)}>
                <span className="clarification-badge">{badge}</span>
                <span>{option.label}{option.description !== null ? ` — ${option.description}` : ''}</span>
              </button>
              : <div key={option.label} className="clarification-option">
                <span className="clarification-badge">{badge}</span>
                <span>{option.label}{option.description !== null ? ` — ${option.description}` : ''}</span>
              </div>
          })}
          {onAnswer !== undefined
            ? <button type="button" className={current.customOpen ? 'clarification-option selected' : 'clarification-option'}
              aria-label={`自定义答案 ${question.question}`} aria-expanded={current.customOpen}
              onClick={() => update(question.questionId, { customOpen: !current.customOpen })}>
              <span className="clarification-badge">+</span>
              <span>自定义答案</span>
            </button>
            : null}
        </div>
        {onAnswer !== undefined && current.customOpen
          ? <textarea className="clarification-custom" aria-label={`输入自定义答案 ${question.question}`}
            placeholder="输入补充说明…" rows={2} value={current.custom}
            onChange={(event) => update(question.questionId, { custom: event.currentTarget.value })} />
          : null}
      </div>
    })}
    {onAnswer !== undefined
      ? <div className="clarification-footer">
        <button type="button" className="primary-button" aria-label={submitLabel}
          disabled={!answeredAll || busy}
          onClick={submit}>{submitLabel}</button>
      </div>
      : null}
    {note !== '' ? <p className="control-note" role="status">{note}</p> : null}
  </div>
}

/** W8-B: same lockstep predicate for the clarification section — the strip's visibility and
 *  the section's own early return read one fact. */
export function clarificationsSectionHasContent(clarifications: DesktopClarifications): boolean {
  if (clarifications.state === 'unavailable') return true
  if (clarifications.state !== 'read') return false
  return clarifications.pending.length > 0 || clarifications.deferred.length > 0 || clarifications.receipts.length > 0
}

/** WP-3c (Ticket 034): the clarification wait cards, deferred rows and receipts. */
export function ClarificationsSection({ clarifications, onAnswer }: {
  readonly clarifications: DesktopClarifications
  readonly onAnswer?: (requestId: string, answers: readonly DesktopClarificationAnswer[]) => Promise<SessionControlResult>
}): ReactNode {
  if (clarifications.state === 'unavailable') {
    return <section className="clarifications-section" aria-label="等待澄清" data-clarifications-state="unavailable">
      <strong>等待澄清</strong>
      <p className="control-note" role="status" data-reason={clarifications.code ?? 'clarifications-unavailable'}>
        待确认问题没加载出来，请重试。
      </p>
    </section>
  }
  if (!clarificationsSectionHasContent(clarifications)) return null
  return <section className="clarifications-section" aria-label="等待澄清">
    {clarifications.pending.length > 0 ? <strong>需要你的选择（{clarifications.pending.length}）</strong> : null}
    {clarifications.pending.map((card) => <ClarificationPendingCard key={card.requestId} card={card}
      {...(onAnswer === undefined ? {} : { onAnswer })} />)}
    {clarifications.pending.length === 0 && clarifications.deferred.length > 0 ? <strong>暂缓的澄清（{clarifications.deferred.length}）</strong> : null}
    {clarifications.deferred.map((item) => <p className="control-note" key={`deferred:${item.requestId}`} data-clarification-deferred={item.reason}>
      {item.questions[0]?.question ?? '待补充问题'} · {item.reason === 'stopped' ? '待继续' : '已中止'}
    </p>)}
    {clarifications.receipts.filter((r) => r.state === 'unknown' || r.state === 'aborted').map((receipt) => <p className="control-note" key={`receipt:${receipt.requestId}`} title={receipt.requestId} data-clarification-receipt={receipt.state}>
      澄清回执 · {CLARIFICATION_RECEIPT_LABEL[receipt.state]}
    </p>)}
    {clarifications.receipts.some((r) => r.state === 'accepted' || r.state === 'effective')
      ? <details className="clarification-receipts-fold" data-clarification-receipts-fold="true">
        <summary>已确认的澄清回执（{clarifications.receipts.filter((r) => r.state === 'accepted' || r.state === 'effective').length}）</summary>
        {clarifications.receipts.filter((r) => r.state === 'accepted' || r.state === 'effective').map((receipt) => <p className="control-note" key={`receipt:${receipt.requestId}`} title={receipt.requestId} data-clarification-receipt={receipt.state}>
          澄清回执 · {CLARIFICATION_RECEIPT_LABEL[receipt.state]}
        </p>)}
      </details>
      : null}
  </section>
}

/** ADR-0313 (S05): the model-queue verdict card — the service's own facts; retry rows display the
 *  service's scheduled delay as a fact (never counted down by the UI). */
/** W8-B: same lockstep predicate for the model-queue card. */
export function modelQueueHasContent(queue: DesktopModelQueue): boolean {
  if (queue.state === 'unavailable') return true
  return queue.state === 'read' && queue.verdict !== 'idle'
}

export function ModelQueueCard({ queue, onVerify }: {
  readonly queue: DesktopModelQueue
  readonly onVerify?: () => void
}): ReactNode {
  if (queue.state === 'unavailable') {
    return <section className="model-queue-card" aria-label="模型排队" data-queue-verdict="unavailable">
      <strong>模型排队状态不可用</strong>
      <p className="queue-reason" data-reason={queue.reason ?? 'model-queue-unavailable'}>排队信息没加载出来，请核对后再试。</p>
      {onVerify !== undefined
        ? <button type="button" className="text-button" aria-label="核对排队状态" onClick={() => onVerify()}>核对</button>
        : null}
    </section>
  }
  if (!modelQueueHasContent(queue)) return null
  const label = { waiting: '等待模型响应', retrying: '正在重试', ready: '模型已就绪', unknown: '排队状态待确认' }[queue.verdict as 'waiting' | 'retrying' | 'ready' | 'unknown']
  return <section className="model-queue-card" aria-label="模型排队" data-queue-verdict={queue.verdict}>
    <strong>{label}</strong>
    {queue.retries.map((retry) => {
      const copy = formatModelQueueRetry(retry, formatDelayMs)
      return <div className="queue-retry" key={retry.retryId}>
        <p>{copy.summary}</p>
        <details className="sage-tech-detail" data-tech-detail="true">
          <summary>展开原始诊断详情</summary>
          <span>{copy.techDetail}</span>
        </details>
      </div>
    })}
    {queue.reason !== null ? <>
      <p className="queue-reason">排队状态暂时无法完整确认，请点击核对刷新。</p>
      <details className="sage-tech-detail" data-tech-detail="true">
        <summary>展开原始诊断详情</summary>
        <span>{queue.reason}</span>
      </details>
    </> : null}
    {queue.verifyOnly || queue.verdict === 'unknown'
      ? <button type="button" className="text-button" aria-label="核对排队状态" onClick={() => onVerify?.()}>核对</button>
      : null}
  </section>
}

// Every control outcome is named (the legacy queue wording, kept): a refusal is never silent and
// the editor stays open so the draft is not lost.
function controlItemNote(result: SessionControlResult, kind: 'edit' | 'remove'): string {
  if (result.ok) return kind === 'edit'
    ? '已提交修改，刷新后生效。'
    : '已提交移除；如果已经开始处理则改不动。'
  const family = describeControlRefusal(result.code)
  if (family !== null) return family
  if (result.code === 'queue-item-not-found') return '这一条已经开始处理，不在排队里了。'
  if (result.code === 'queue-no-session') return '还没有会话：没有队列项可改。'
  if (result.code === 'queue-edit-invalid') return '修改内容为空或超长：没有提交。'
  return explainRefusal('未受理', result.code ?? 'unknown')
}

/** ADR-0313 (S07): one editable item list shared by the pending inputs and the queue occurrences.
 *  Edit is inline (draft swap); remove is explicit — both ride the existing compliant routes, and
 *  every outcome is named in the list's own note. Editing is offered only where the list's facts
 *  allow it (pending: the item's own editable; queue: the queued position only), and only when a
 *  handler is wired — never a dead control. */
export function ControlItemList({ label, ariaLabel, items, onEdit, onRemove }: {
  readonly label: string
  /** Optional stable accessible name when the visible label carries a state suffix. */
  readonly ariaLabel?: string
  readonly items: readonly {
    readonly id: string
    readonly text: string
    readonly badge: string
    /** T-W2-05: the knowledge scope frozen at submission; never re-read from the composer. */
    readonly scopeNote?: string
    /** Editing needs the FULL text. A truncated preview must never be written back. */
    readonly editable: boolean
    /** Removal only needs the item's identity, so it is its own permission: a truncated row is
     *  not editable but must still be removable while the queue still holds it. Conflating the
     *  two is what left "请删除后重发" pointing at a disabled button. */
    readonly removable: boolean
    readonly lockNote?: string
  }[]
  readonly onEdit?: (itemId: string, text: string) => Promise<SessionControlResult>
  readonly onRemove?: (itemId: string) => Promise<SessionControlResult>
}): ReactNode {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [note, setNote] = useState('')
  if (items.length === 0) return null
  const save = (itemId: string) => {
    if (onEdit === undefined) return
    const text = draft.trim()
    if (text === '') { setNote('未提交（内容为空）。'); return }
    void onEdit(itemId, text).then((result) => {
      setNote(controlItemNote(result, 'edit'))
      if (result.ok) setEditingId(null)
    })
  }
  const remove = (itemId: string) => {
    if (onRemove === undefined) return
    void onRemove(itemId).then((result) => setNote(controlItemNote(result, 'remove')))
  }
  return <div className="control-list" aria-label={ariaLabel ?? label}>
    <strong>{label}（{items.length}）</strong>
    <ul>{items.map((item) => <li key={item.id}>
      {editingId === item.id
        ? <>
          <input aria-label={`编辑 ${item.text}`} value={draft} onChange={(event) => setDraft(event.target.value)} />
          <button type="button" className="text-button" aria-label="保存修改" onClick={() => save(item.id)}>保存</button>
          <button type="button" className="text-button" aria-label="取消编辑" onClick={() => setEditingId(null)}>取消</button>
        </>
        : <>
          <span className="control-item-text">{item.text}</span>
          <span className="control-item-badge">{item.badge}</span>
          {item.scopeNote === undefined ? null : <small className="control-item-scope">{item.scopeNote}</small>}
          {item.editable && onEdit !== undefined
            ? <button type="button" className="text-button" aria-label={`编辑项 ${item.text}`}
              onClick={() => { setEditingId(item.id); setDraft(item.text) }}>编辑</button>
            : null}
          {item.removable && onRemove !== undefined
            ? <button type="button" className="text-button" aria-label={`移除项 ${item.text}`}
              onClick={() => remove(item.id)}>移除</button>
            : null}
          {item.lockNote !== undefined
            ? <small className="control-item-lock">{item.lockNote}</small>
            : null}
        </>}
    </li>)}</ul>
    {note !== '' ? <p className="control-note" role="status">{note}</p> : null}
  </div>
}

const TOOL_TABLE_PREVIEW_ROWS = 50

function ToolResultTableField({ field, onSuggest }: {
  readonly field: Extract<DesktopToolResultField, { readonly kind: 'table' }>
  readonly onSuggest?: (text: string, forceAppend?: boolean) => void
}): ReactNode {
  const [expanded, setExpanded] = useState(false)
  const [copyNote, setCopyNote] = useState<{ readonly text: string; readonly isError: boolean } | null>(null)
  const truncated = !expanded && field.rows.length > TOOL_TABLE_PREVIEW_ROWS
  const visibleRows = truncated ? field.rows.slice(0, TOOL_TABLE_PREVIEW_ROWS) : field.rows
  const handleCopyCsv = (): void => {
    const csv = [field.columns.join(','), ...field.rows.map((r) => r.map((c) => `"${String(c).replaceAll('"', '""')}"`).join(','))].join('\n')
    const writeText = globalThis.navigator?.clipboard?.writeText
    if (typeof writeText !== 'function') {
      setCopyNote({ text: '未能写入系统剪贴板，请检查权限或直接导出文件', isError: true })
      return
    }
    try {
      void Promise.resolve(writeText.call(globalThis.navigator.clipboard, csv)).then(
        () => setCopyNote({ text: '已复制 CSV', isError: false }),
        () => setCopyNote({ text: '未能写入系统剪贴板，请检查权限或直接导出文件', isError: true }),
      )
    } catch {
      setCopyNote({ text: '未能写入系统剪贴板，请检查权限或直接导出文件', isError: true })
    }
  }
  return <div className="tool-result-table-wrap">
    <table className="tool-result-table">
      <thead><tr>{field.columns.map((column, index) => <th key={index}>{column}</th>)}</tr></thead>
      <tbody>{visibleRows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody>
    </table>
    <div className="page-tools">
      {field.rows.length > TOOL_TABLE_PREVIEW_ROWS
        ? <button type="button" className="text-button" aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}>
            {expanded
              ? `收起至前 ${String(TOOL_TABLE_PREVIEW_ROWS)} 行`
              : `展开全部 ${String(field.rows.length)} 行（剩余 ${String(field.rows.length - TOOL_TABLE_PREVIEW_ROWS)} 行）`}
          </button>
        : null}
      <button type="button" className="text-button" aria-label="复制表格CSV"
        onClick={handleCopyCsv}>复制 CSV</button>
      {copyNote !== null
        ? <span className="control-note" role={copyNote.isError ? 'alert' : 'status'} data-csv-copy-status={copyNote.isError ? 'error' : 'ok'}>{copyNote.text}</span>
        : null}
      {onSuggest !== undefined
        ? <>
          <button type="button" className="text-button" aria-label="将表格带入输入框"
            onClick={() => {
              const csv = [field.columns.join(','), ...field.rows.map((r) => r.join(','))].join('\n')
              onSuggest(`请基于以下工具核算结果表给出可执行优化方案：\n${csv}`, true)
            }}>带入输入框</button>
          <button type="button" className="text-button" aria-label="将表格提炼为知识卡"
            onClick={() => {
              const summary = field.rows.map((r) => r.join(':')).join('；').slice(0, 120)
              onSuggest(`/dream ${summary}`, true)
            }}>提炼知识卡</button>
        </>
        : null}
    </div>
  </div>
}

/** ADR-0314 (M05): the typed tool results (Ticket 033 kernel) — text / key-values / table / link /
 *  image fields render through owned shapes only; an unsupported declared type and a refused field
 *  are named, never approximated. Images open through the existing artifact action.
 *  Exported for the A1 process assembly (session-process.tsx) — one field renderer, two views. */
export function ToolResultFieldView({ field, onArtifactOpen, onOpenExternal, onSuggest }: {
  readonly field: DesktopToolResultField
  readonly onArtifactOpen?: (artifactId: string) => void
  readonly onOpenExternal?: (url: string) => void
  readonly onSuggest?: (text: string, forceAppend?: boolean) => void
}): ReactNode {
  // 桌面审计 F-019：工具原始文本（shell stdout 等）默认折叠为「原始输出 · N 行」，
  // 短文本保持内联；证据仍可一键展开，不再整段直出会话正文。
  if (field.kind === 'text') {
    const lineCount = field.text.split('\n').length
    return lineCount > 3 || field.text.length > 200
      ? <details className="tool-result-raw"><summary>{`原始输出 · ${lineCount} 行`}</summary><pre className="tool-result-text">{field.text}</pre></details>
      : <pre className="tool-result-text">{field.text}</pre>
  }
  if (field.kind === 'key-values') return <div className="tool-result-kvs">
    {field.entries.map((entry, index) => <span className="tool-result-kv" key={index}>{entry.name}：{entry.value}</span>)}
  </div>
  if (field.kind === 'table') return <ToolResultTableField field={field} {...(onSuggest === undefined ? {} : { onSuggest })} />
  if (field.kind === 'link') {
    return onOpenExternal !== undefined
      ? <button type="button" className="text-button tool-result-link" aria-label={`打开链接 ${field.label}`} onClick={() => onOpenExternal(field.url)}>{field.label}（{field.host}）</button>
      : <span className="tool-result-link">{field.label}（{field.host}）</span>
  }
  if (field.kind === 'image') {
    return onArtifactOpen !== undefined
      ? <button type="button" className="text-button" aria-label={`打开图片产物 ${field.name}`} onClick={() => onArtifactOpen(field.artifactId)}>{field.name}</button>
      : <span className="tool-result-link">{field.name}</span>
  }
  if (field.kind === 'fallback') {
    // UI-T14: the entry is kept, never approximated or dropped. The sanitized structural note
    // lives only inside the collapsed diagnostic area; the main copy carries no machine code.
    return <div className="tool-result-fallback" data-result-kind="fallback">
      <p className="tool-result-note" role="status" data-reason={field.code}>这部分结果结构与预期不符，已降级展示（内容未丢弃）。</p>
      <details className="sage-tech-detail-flat" data-tech-detail="true">
        <summary>展开原始诊断详情</summary>
        <pre className="tool-result-text">{field.techDetail}</pre>
      </details>
    </div>
  }
  return <span className="tool-result-note" data-reason={field.code}>未受理。</span>
}

export function ToolResultsSection({ toolResults, onArtifactOpen, onOpenExternal, onSuggest, knowledgeCoverage }: {
  readonly toolResults: DesktopToolResults
  readonly onArtifactOpen?: (artifactId: string) => void
  readonly onOpenExternal?: (url: string) => void
  readonly onSuggest?: (text: string, forceAppend?: boolean) => void
  readonly knowledgeCoverage?: KnowledgeCoverageView
}): ReactNode {
  const coverage = knowledgeCoverage === undefined
    ? null
    : <KnowledgeCoverageSection coverage={knowledgeCoverage} {...(onOpenExternal === undefined ? {} : { onOpenExternal })} />
  if (toolResults.state !== 'read') {
    // An unavailable read is named with its reason — never rendered as "no results".
    return <section className="tool-results-section" aria-label="工具结果">
      <strong>工具结果</strong>
      <p className="control-note" role="status" data-reason={toolResults.reason}>工具结果暂时读不出来——不据此断言无结果。</p>
      {coverage}
    </section>
  }
  if (toolResults.results.length === 0) {
    return coverage === null ? null : <section className="tool-results-section" aria-label="工具结果">{coverage}</section>
  }
  // T-W6-01: a structured business result is projected as its own card, not as an empty row here.
  const visibleResults = toolResults.results.filter((result) => result.state !== 'read' || result.businessCard === undefined)
  if (visibleResults.length === 0) {
    return coverage === null ? null : <section className="tool-results-section" aria-label="工具结果">{coverage}</section>
  }
  return <section className="tool-results-section" aria-label="工具结果">
    <strong>工具结果（{visibleResults.length}）</strong>
    <ul>{visibleResults.map((result) => {
      // The log's event.time unit is not pinned by any evidence — no absolute timestamp is
      // fabricated from it (review fix); the row shows the title and tool only.
      return <li key={result.resultId} className="tool-result-row">
        <div className="tool-result-head">{result.tool === '' || result.title === result.tool ? result.title : `${result.title} · ${result.tool}`}</div>
        {result.state === 'unsupported'
          ? <p className="tool-result-note">不支持的结果类型（{result.declaredType}）。</p>
          : result.fields.map((field, index) => <ToolResultFieldView field={field} {...(onArtifactOpen === undefined ? {} : { onArtifactOpen })} {...(onOpenExternal === undefined ? {} : { onOpenExternal })} {...(onSuggest === undefined ? {} : { onSuggest })} key={index} />)}
      </li>
    })}</ul>
    {coverage}
  </section>
}

