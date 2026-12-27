import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'

import { summarizeApprovalRisk } from '../../../experts/expert-tool-policy.js'
import { toolEffect } from '../../../../domain/tool-authorization.js'
import { classifyMcpToolClass } from '../../../../base/mcp-tool-classifier.js'
import { Checkbox } from '../ui/choice-controls.js'
import { Icon } from '../ui/icons.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { approvalWarningCopy, formatApprovalSummary, grantScopeLabel } from './session-copy.js'
import { KeyboardApprovalDock, type DryRunFinancialDiffItem } from './keyboard-approval-dock.js'
import { describeControlRefusal, type SessionControlResult } from './session-controls.js'
import { CLARIFICATION_REFUSAL } from './transport-refusals.js'
import {
  ApprovalQueueTabs,
  CommandApprovalPreview,
  extractApprovalDiffLines,
  HighRiskSignOffConfirm,
  WriteApprovalDiffPreview,
} from './session-action-dock-helpers.js'
import {
  SessionEstimatePanel,
  type ActionDockQuotaInfo,
  type EstimatePanelData,
} from './session-estimate-panel.js'
import type {
  DesktopApprovalCard,
  DesktopApprovalGrantScope,
  DesktopApprovalLapsed,
  DesktopApprovals,
  DesktopClarificationAnswer,
  DesktopClarificationCard,
  DesktopClarifications,
} from './session.js'

/**
 * CUX-05 (ADR-0585 §6 #9): composer-replacement Action Dock.
 * Priority: quota -> approval -> clarification -> lapsed -> estimate.
 * Escape is swallowed inside the dock so the active decision is never dismissed accidentally,
 * while the user's draft in the composer stays preserved underneath.
 */

export interface SessionActionDockProps {
  readonly quota?: ActionDockQuotaInfo | null
  readonly approvals?: DesktopApprovals | null
  readonly clarifications?: DesktopClarifications | null
  readonly grantScopes?: readonly DesktopApprovalGrantScope[]
  readonly estimate?: EstimatePanelData | null
  readonly workspaceRoot?: string
  readonly canSkipClarification?: boolean
  readonly onAnswerApproval?: (
    card: DesktopApprovalCard,
    outcome: 'allowed-once' | 'rejected',
    selectedScopes?: readonly DesktopApprovalGrantScope[],
    capabilityLease?: boolean,
  ) => Promise<SessionControlResult>
  readonly onWithdrawApproval?: (card: DesktopApprovalCard) => Promise<SessionControlResult>
  readonly onAnswerClarification?: (
    card: DesktopClarificationCard,
    answers: readonly DesktopClarificationAnswer[],
  ) => Promise<SessionControlResult>
  readonly onSkipClarification?: (card: DesktopClarificationCard) => Promise<SessionControlResult> | void
  readonly onAcknowledgeLapsed?: (item: DesktopApprovalLapsed) => void
  readonly onRequestEstimate?: () => void
  readonly onApproveEstimate?: () => void
  readonly onRejectEstimate?: () => void
  readonly onEditScope?: (nextScope: string) => void
  readonly onRetryEstimate?: () => void
  readonly onOpenBilling?: () => void
  readonly onResumeAfterQuota?: () => void
  readonly onExpandKnowledgeScope?: (connectorId: string) => Promise<SessionControlResult | void> | void
}

function scopeDisplayLabel(scope: DesktopApprovalGrantScope['scope']): string {
  if (scope === 'file') return '此文件'
  return grantScopeLabel(scope) ?? '指定范围'
}

function dockConnectorId(toolName: string): string | null {
  const parts = toolName.split('__')
  return parts.length >= 3 && parts[0] === 'mcp' && parts[1] !== undefined && parts[1] !== '' ? parts[1] : null
}

function scopeKeyOf(item: DesktopApprovalGrantScope): string {
  return `${item.scope}:${item.ref}:${item.toolClass ?? 'all'}`
}

const GRANT_EXPIRY_OPTIONS: readonly { readonly value: 'default' | '24' | '168' | '720'; readonly label: string }[] = [
  { value: 'default', label: '长期有效（可在设置页撤销）' },
  { value: '24', label: '24 小时' },
  { value: '168', label: '7 天' },
  { value: '720', label: '30 天' },
]

function formatScopeChoiceLabel(item: DesktopApprovalGrantScope, expiryChoice: 'default' | '24' | '168' | '720' = 'default'): string {
  const expiryText = expiryChoice === '24'
    ? '24 小时内有效'
    : expiryChoice === '168'
      ? '7 天内有效'
      : expiryChoice === '720'
        ? '30 天内有效'
        : (item.expiresAt === null ? '长期有效，可在设置页撤销' : `有效期至 ${item.expiresAt}`)
  if (item.scope === 'connector') {
    if (item.toolClass === 'readonly') return `记住本连接器全部只读检索工具 · ${item.ref}（${expiryText}）`
    if (item.toolClass === 'feedback') return `记住本连接器反馈回执工具 · ${item.ref}（${expiryText}）`
  }
  return `${scopeDisplayLabel(item.scope)} · ${item.ref}（${expiryText}）`
}

function blockEscape(event: KeyboardEvent<HTMLElement>): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
  }
}

export function SessionActionDock({
  quota,
  approvals,
  clarifications,
  grantScopes = [],
  estimate,
  workspaceRoot,
  canSkipClarification = false,
  onAnswerApproval,
  onWithdrawApproval,
  onAnswerClarification,
  onSkipClarification,
  onAcknowledgeLapsed,
  onRequestEstimate,
  onApproveEstimate,
  onRejectEstimate,
  onEditScope,
  onRetryEstimate,
  onOpenBilling,
  onResumeAfterQuota,
  onExpandKnowledgeScope,
}: SessionActionDockProps): ReactNode {
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [highRiskArmed, setHighRiskArmed] = useState(false)
  const [expandKnowledgeScope, setExpandKnowledgeScope] = useState(false)
  const [exportSnapshotBeforeWrite, setExportSnapshotBeforeWrite] = useState(true)
  const [activeApprovalIdx, setActiveApprovalIdx] = useState(0)
  const [selectedScopeKeys, setSelectedScopeKeys] = useState<ReadonlySet<string>>(() => new Set())
  const [grantExpiryChoice, setGrantExpiryChoice] = useState<'default' | '24' | '168' | '720'>('default')
  const [clarificationPicked, setClarificationPicked] = useState<Readonly<Record<string, readonly string[]>>>({})
  const [clarificationCustom, setClarificationCustom] = useState<Readonly<Record<string, string>>>({})
  const [dismissedLapsedIds, setDismissedLapsedIds] = useState<ReadonlySet<string>>(() => new Set())
  const inFlightRef = useRef(false)
  const dockRef = useRef<HTMLElement | null>(null)
  const prevDockKeyRef = useRef<string | null>(null)

  const pendingApprovals = approvals?.state === 'read' ? approvals.pending : []
  const pendingClarifications = clarifications?.state === 'read' ? clarifications.pending : []
  const rawLapsed = approvals?.state === 'read' ? (approvals.lapsed ?? []) : []
  const activeLapsed = rawLapsed.filter((item) => !dismissedLapsedIds.has(item.requestId))
  const totalPending = pendingApprovals.length + pendingClarifications.length
  const activeDockKey = quota?.exhausted === true
    ? 'quota'
    : pendingApprovals.length > 0
      ? `approval:${pendingApprovals[0]!.requestId}`
      : pendingClarifications.length > 0
        ? `clarification:${pendingClarifications[0]!.requestId}`
        : activeLapsed.length > 0
          ? `lapsed:${activeLapsed[0]!.requestId}`
          : estimate !== null && estimate !== undefined
            ? 'estimate'
            : null

  useEffect(() => {
    const prevKey = prevDockKeyRef.current
    prevDockKeyRef.current = activeDockKey
    if (activeDockKey === null || prevKey === activeDockKey) return
    if (prevKey !== null) {
      setSelectedScopeKeys(new Set())
      setGrantExpiryChoice('default')
      setNotice(null)
    }
    setHighRiskArmed(false)
    setExpandKnowledgeScope(false)
    setExportSnapshotBeforeWrite(true)
    setActiveApprovalIdx(0)
    if (typeof document === 'undefined') return
    const active = document.activeElement
    const insideConversation = active === null
      || active === document.body
      || active === document.documentElement
      || (active instanceof HTMLElement && active.closest('.session-page, .home-composer, .sage-action-dock') !== null)
    if (insideConversation) {
      dockRef.current?.focus({ preventScroll: true })
    }
  }, [activeDockKey])

  const activeApprovalRequestId = pendingApprovals.length > 0
    ? pendingApprovals[Math.min(activeApprovalIdx, pendingApprovals.length - 1)]!.requestId
    : null
  useEffect(() => {
    setHighRiskArmed(false)
  }, [activeApprovalRequestId])

  const estimateProps = {
    busy,
    ...(onRequestEstimate === undefined ? {} : { onRequestEstimate }),
    ...(onApproveEstimate === undefined ? {} : { onApproveEstimate }),
    ...(onRejectEstimate === undefined ? {} : { onRejectEstimate }),
    ...(onEditScope === undefined ? {} : { onEditScope }),
    ...(onRetryEstimate === undefined ? {} : { onRetryEstimate }),
    ...(onOpenBilling === undefined ? {} : { onOpenBilling }),
    ...(onResumeAfterQuota === undefined ? {} : { onResumeAfterQuota }),
  }

  // Priority 1: quota exhausted guard (Frame 761:2)
  if (quota?.exhausted === true) {
    return <section ref={dockRef} className="sage-action-dock action-dock-levitating"
      data-dock-kind="quota"
      data-tone="danger"
      role="region"
      aria-label="等待确认处理"
      tabIndex={-1}
      onKeyDown={blockEscape}>
      <SessionEstimatePanel quota={quota} {...estimateProps} />
    </section>
  }

  // Priority 2a: T-W6-01 controlled business action. The card is amber 状态待核定 until the
  // answer route records a receipt; it never renders as executed before that receipt exists.
  if (pendingApprovals.length > 0 && pendingApprovals[0]!.businessAction !== undefined) {
    const card = pendingApprovals[0]!
    const action = card.businessAction!
    const submitBusinessAction = async (outcome: 'allowed-once' | 'rejected') => {
      if (onAnswerApproval === undefined || busy || inFlightRef.current) return
      inFlightRef.current = true
      setBusy(true)
      setNotice(null)
      try {
        const result = await onAnswerApproval(card, outcome)
        if (!result.ok) {
          setNotice(describeControlRefusal(result.code) ?? explainRefusal('本次行动确认未生效', result.code))
        } else if (result.receiptState === 'pending_verification') {
          setNotice('状态待核定（已记录，未获落盘或远端版本编号前不会标记为已生效）。')
        } else if (result.receiptState === 'unknown') {
          setNotice('结果未知（已记录，待核对，不自动重试）。')
        } else if (outcome === 'rejected') {
          setNotice('已拒绝，本次不执行。')
        } else {
          setNotice('已批准 · 等待执行回执')
        }
      } finally {
        inFlightRef.current = false
        setBusy(false)
      }
    }
    return <section ref={dockRef} className="sage-action-dock action-dock-levitating sage-chat-card-l2 sage-approval-card"
      data-dock-kind="business-action"
      data-tone="warning"
      data-dock-state="awaiting_approval"
      data-request-id={card.requestId}
      data-business-intent={action.intent}
      role="region"
      aria-label="受控行动待确认"
      tabIndex={-1}
      onKeyDown={blockEscape}>
      <div className="sage-chat-card-head">
        <strong><Icon name="bolt" size={14} /> 受控行动待确认</strong>
        <span className="sage-tone-badge" data-tone="warning">状态待核定</span>
      </div>
      <div className="approval-summary-lines action-dock-impact-well">
        <p className="control-note"><strong>将要做什么：</strong>{action.label}</p>
        <p className="control-note"><strong>影响范围：</strong>当前任务（单次）</p>
        <p className="control-note" data-business-awaiting="true">未获批准与回执前不会执行，也不会提前标记为已生效。</p>
      </div>
      <details className="sage-tech-detail" data-tech-detail="true">
        <summary>展开原始诊断详情</summary>
        <span>{`requestId:${card.requestId} · intent:${action.intent}`}</span>
      </details>
      {notice !== null ? <p className="control-note" role="status">{notice}</p> : null}
      {onAnswerApproval !== undefined
        ? <div className="control-actions">
          <button type="button" className="primary-button action-dock-approve-btn" disabled={busy}
            onClick={() => { void submitBusinessAction('allowed-once') }}>允许这一次</button>
          <button type="button" className="text-button" disabled={busy}
            onClick={() => { void submitBusinessAction('rejected') }}>不允许</button>
        </div>
        : <p className="business-action-hint">受控执行入口尚未接入</p>}
    </section>
  }

  // Priority 2: pending approval card
  if (pendingApprovals.length > 0) {
    const clampedApprovalIdx = Math.min(activeApprovalIdx, pendingApprovals.length - 1)
    const card = pendingApprovals[clampedApprovalIdx]!
    const approvalPosition = clampedApprovalIdx + 1
    const risk = summarizeApprovalRisk(card.toolName, card.reason)
    const summary = formatApprovalSummary(card.toolName, risk.riskLevel, card.reason ?? '', workspaceRoot)
    const connectorId = dockConnectorId(card.toolName)
    const mcpToolClass = connectorId !== null ? classifyMcpToolClass(card.toolName) : null
    const baseScopes = mcpToolClass === 'write'
      ? grantScopes.filter((s) => !(s.scope === 'connector' && s.allowedOnce === false))
      : grantScopes
    const hasConnectorScope = connectorId !== null && (mcpToolClass === 'readonly' || mcpToolClass === 'feedback')
    const alreadyListed = hasConnectorScope && baseScopes.some((s) =>
      s.scope === 'connector' && s.ref === connectorId && (s.toolClass ?? mcpToolClass) === mcpToolClass)
    const effectiveGrantScopes: readonly DesktopApprovalGrantScope[] = hasConnectorScope && !alreadyListed
      ? [{ scope: 'connector', ref: connectorId, allowedOnce: false, expiresAt: null, toolClass: mcpToolClass }, ...baseScopes]
      : baseScopes
    const activeScopes = effectiveGrantScopes.filter((item) => selectedScopeKeys.has(scopeKeyOf(item)))

    const toggleScope = (scopeItem: DesktopApprovalGrantScope) => {
      const key = scopeKeyOf(scopeItem)
      setSelectedScopeKeys((prev) => {
        const next = new Set(prev)
        if (next.has(key)) next.delete(key)
        else next.add(key)
        return next
      })
    }

    const submitApproval = async (outcome: 'allowed-once' | 'rejected', capabilityLease = false) => {
      if (onAnswerApproval === undefined || busy || inFlightRef.current) return
      const shouldExpandKnowledge = outcome === 'allowed-once' && !capabilityLease && expandKnowledgeScope && connectorId !== null
      inFlightRef.current = true
      setBusy(true)
      setNotice(null)
      try {
        const resolvedScopes = outcome === 'allowed-once' && activeScopes.length > 0
          ? (grantExpiryChoice === 'default'
              ? activeScopes
              : activeScopes.map((item) => ({
                  ...item,
                  expiresAt: new Date(Date.now() + Number(grantExpiryChoice) * 3_600_000).toISOString(),
                })))
          : undefined
        const result = capabilityLease
          ? await onAnswerApproval(card, outcome, resolvedScopes, true)
          : await onAnswerApproval(card, outcome, resolvedScopes)
        if (!result.ok) {
          setNotice(describeControlRefusal(result.code) ?? explainRefusal('本次授权确认未生效', result.code))
        } else if (result.receiptState === 'pending_verification') {
          setNotice('状态待核定（已记录，未获落盘或远端版本编号前不会标记为已生效）。')
        } else if (result.receiptState === 'unknown') {
          setNotice('结果未知（已记录，待核对，不自动重试）。')
        } else if (capabilityLease) {
          setNotice('已单次放行，并签发 30 分钟同类免审租约。')
        } else if (shouldExpandKnowledge && onExpandKnowledgeScope !== undefined) {
          const expanded = await onExpandKnowledgeScope(connectorId)
          if (expanded !== undefined && !expanded.ok) {
            setNotice(describeControlRefusal(expanded.code) ?? explainRefusal('已单次放行，但知识库查询范围未能扩展', expanded.code))
          } else {
            setNotice('已单次放行，并扩展本轮关联知识库查询范围。')
          }
        }
      } finally {
        setExpandKnowledgeScope(false)
        inFlightRef.current = false
        setBusy(false)
      }
    }

    const withdrawApproval = async () => {
      if (onWithdrawApproval === undefined || busy || inFlightRef.current) return
      inFlightRef.current = true
      setBusy(true)
      setNotice(null)
      try {
        const result = await onWithdrawApproval(card)
        if (!result.ok) {
          setNotice(describeControlRefusal(result.code) ?? explainRefusal('撤回等待未生效', result.code))
        } else {
          setNotice(result.receiptState === 'unknown' ? '结果未知（已记录，待核对，不自动重试）。' : '已撤回等待')
        }
      } finally {
        inFlightRef.current = false
        setBusy(false)
      }
    }

    const partialWarning = approvals?.state === 'read' ? (approvals.partialWarning ?? null) : null
    const techLines = [
      `requestId:${card.requestId}`,
      `tool:${card.toolName}`,
      card.callId === null ? '' : `callId:${card.callId}`,
      risk.targetSummary,
    ].filter((part) => part !== '')

    const dockAction = card.summary !== undefined
      ? (card.summary.target !== '' ? `${card.summary.action}（${card.summary.target}）` : card.summary.action)
      : summary.action
    const dockScope = card.summary !== undefined ? card.summary.scope : summary.scope
    const keyboardDiffs: readonly DryRunFinancialDiffItem[] = extractApprovalDiffLines(card.reason).map((line, index) => ({
      label: `变更 ${String(index + 1)}`,
      beforeText: line.kind === 'add' ? '（无）' : line.text,
      afterText: line.kind === 'del' ? '（无）' : line.text,
      deltaText: line.kind === 'del' ? '删除' : line.kind === 'add' ? '新增' : '调整',
      severity: line.kind === 'del' ? 'danger' as const : line.kind === 'add' ? 'normal' as const : 'warn' as const,
    }))
    const destructiveApproval = risk.riskLevel === 'high' || toolEffect(card.toolName) === 'destructive'
    return <section ref={dockRef} className="sage-action-dock action-dock-levitating sage-chat-card-l2 sage-approval-card"
      data-dock-kind="approval"
      data-request-id={card.requestId}
      data-approval-tool={card.toolName}
      data-risk-level={risk.riskLevel}
      data-tone={risk.riskLevel === 'high' ? 'danger' : 'warning'}
      role="region"
      aria-label="需要你确认"
      tabIndex={-1}
      onKeyDown={blockEscape}>
      <div className="sage-chat-card-head">
        <strong><Icon name="clock" size={14} /> 需要你确认</strong>
        <span className="sg-approval-risk-group">
          <span className="sage-tone-badge" data-tone={risk.riskLevel === 'high' ? 'danger' : 'warning'} data-risk-level={risk.riskLevel}>
            {risk.badgeLabel}
          </span>
          <span className="sage-tone-badge" data-tone={risk.riskLevel === 'high' ? 'danger' : 'warning'}>
            {`第 ${String(approvalPosition)} / ${String(totalPending)} 项`}
          </span>
        </span>
      </div>
      <ApprovalQueueTabs
        cards={pendingApprovals}
        activeIndex={clampedApprovalIdx}
        onSelectIndex={(idx) => {
          setActiveApprovalIdx(idx)
          setHighRiskArmed(false)
          setExpandKnowledgeScope(false)
          setExportSnapshotBeforeWrite(true)
          setSelectedScopeKeys(new Set())
          setGrantExpiryChoice('default')
          setNotice(null)
        }}
      />
      <div className="approval-summary-lines action-dock-impact-well">
        <p className="control-note"><strong>将要做什么：</strong>{dockAction}</p>
        <p className="control-note"><strong>影响范围：</strong>{dockScope}</p>
        <p className="control-note"><strong>预计影响：</strong>{summary.impact}</p>
      </div>
      <CommandApprovalPreview toolName={card.toolName} reason={card.reason} workspaceRoot={workspaceRoot} />
      <WriteApprovalDiffPreview lines={extractApprovalDiffLines(card.reason)} />
      {onAnswerApproval !== undefined && (mcpToolClass === 'write' || risk.riskLevel === 'high') && card.toolName.startsWith('mcp__')
        ? <div className="approval-snapshot-option" data-snapshot-option="true">
          <Checkbox checked={exportSnapshotBeforeWrite} onChange={setExportSnapshotBeforeWrite}
            label="写入前自动导出线上原数据快照至工作区成果库" />
        </div>
        : null}
      {partialWarning !== null
        ? <p className="control-note" role="status" data-approval-warning={partialWarning}>
          {approvalWarningCopy(pendingApprovals.length > 0)}
        </p>
        : null}
      {onAnswerApproval !== undefined && mcpToolClass === 'write'
        ? <>
          <p className="sg-approval-tier-note" data-mcp-tool-class="write">该连接器写操作仅支持单次确认，不可设为连接器长期放行。</p>
          <p className="sg-approval-single-write" data-single-write-approval="true">本次仅批准这一次写入（单次有效，不扩大知识库查询范围）。</p>
          <div className="approval-knowledge-scope" data-knowledge-scope-expanded={expandKnowledgeScope ? 'true' : 'false'}>
            <Checkbox checked={expandKnowledgeScope} onChange={setExpandKnowledgeScope}
              label="单独确认：同时扩大本任务的知识库查询范围" />
            <span className="approval-knowledge-default">默认不勾选</span>
          </div>
        </>
        : null}
      {effectiveGrantScopes.length > 0 || (estimate !== null && estimate !== undefined)
        ? <details className="approval-scope-panel" data-scope-disclosure="true">
          <summary><Icon name="down" size={12} /> 更多授权范围与用量估算</summary>
          {effectiveGrantScopes.length > 0
            ? <>
              <ul className="workspace-list" aria-label="授权范围选项">
                {effectiveGrantScopes.map((scopeItem) => {
                  const key = scopeKeyOf(scopeItem)
                  const checked = selectedScopeKeys.has(key)
                  return <li key={key} className="matter-row">
                    <Checkbox
                      checked={checked}
                      onChange={() => toggleScope(scopeItem)}
                      label={formatScopeChoiceLabel(scopeItem, grantExpiryChoice)}
                    />
                  </li>
                })}
              </ul>
              <div className="sg-grant-expiry-row">
                <span>自动放行有效期</span>
                <select
                  className="approval-grant-hours"
                  aria-label="授权有效期"
                  value={grantExpiryChoice}
                  onChange={(event) => {
                    const v = event.currentTarget.value
                    if (v === 'default' || v === '24' || v === '168' || v === '720') setGrantExpiryChoice(v)
                  }}>
                  {GRANT_EXPIRY_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </div>
            </>
            : null}
          {estimate !== null && estimate !== undefined
            ? <SessionEstimatePanel estimate={estimate} {...estimateProps} />
            : null}
        </details>
        : null}
      <details className="sage-tech-detail" data-tech-detail="true">
        <summary>展开原始诊断详情</summary>
        <span>{techLines.join(' · ')}</span>
      </details>
      {notice !== null ? <p className="control-note" role="status">{notice}</p> : null}
      {onAnswerApproval !== undefined && risk.riskLevel === 'high'
        ? <HighRiskSignOffConfirm checked={highRiskArmed} disabled={busy} onChange={setHighRiskArmed} />
        : null}
      {risk.riskLevel === 'high' && highRiskArmed
        ? <p className="control-note sg-high-risk-confirm-note" role="status" data-high-risk-armed="true">已确认高风险范围：点击「批准并执行」执行本次操作，或点击「不允许」取消。</p>
        : null}
      {onAnswerApproval !== undefined || (card.withdrawable && onWithdrawApproval !== undefined)
        ? <div className={risk.riskLevel === 'high' ? 'control-actions control-actions--high-risk' : 'control-actions'}
          data-high-risk-guard={risk.riskLevel === 'high' ? 'true' : undefined}>
          {onAnswerApproval !== undefined
            ? <>
              <button type="button" className="primary-button action-dock-approve-btn"
                disabled={busy || (risk.riskLevel === 'high' && !highRiskArmed)}
                data-danger={risk.riskLevel === 'high' ? 'true' : undefined}
                data-high-risk-armed={risk.riskLevel === 'high' && highRiskArmed ? 'true' : undefined}
                onClick={() => {
                  if (risk.riskLevel === 'high' && !highRiskArmed) return
                  setHighRiskArmed(false)
                  void submitApproval('allowed-once')
                }}>{risk.riskLevel === 'high' ? '批准并执行' : '允许这一次'}</button>
              <button type="button" className="text-button" disabled={busy}
                onClick={() => { setHighRiskArmed(false); void submitApproval('rejected') }}>不允许</button>
            </>
            : null}
          {card.withdrawable && onWithdrawApproval !== undefined
            ? <button type="button" className="text-button" aria-label={`撤回等待 ${card.toolName}`} disabled={busy}
              onClick={() => { setHighRiskArmed(false); void withdrawApproval() }}>撤回等待</button>
            : null}
        </div>
        : null}
      {onAnswerApproval !== undefined
        ? <div className="sg-keyboard-approval-slot" data-keyboard-approval-dock="true">
          <KeyboardApprovalDock
            title={risk.badgeLabel}
            summaryText={`${dockAction} · ${summary.impact}`}
            scopeLabels={{ matterLabel: card.summary?.scope ?? '当前任务', productLabel: connectorId ?? '本地', actionLabel: dockAction, workspaceLabel: workspaceRoot ?? '当前工作区' }}
            destructiveHint={destructiveApproval}
            turnTainted={card.turnTainted === true}
            dryRunDiffs={keyboardDiffs}
            disabled={busy}
            onApproveOnce={() => {
              if (risk.riskLevel === 'high' && !highRiskArmed) {
                setNotice('高风险操作：请先勾选上方风险确认框，再点击「批准并执行」。')
                return
              }
              setHighRiskArmed(false)
              void submitApproval('allowed-once')
            }}
            onApproveWith30mLease={() => { setHighRiskArmed(false); void submitApproval('allowed-once', true) }}
            onReject={() => { setHighRiskArmed(false); void submitApproval('rejected') }}
          />
        </div>
        : null}
    </section>
  }

  // Priority 3: pending clarification card
  if (pendingClarifications.length > 0) {
    const card = pendingClarifications[0]!
    const positionIndex = pendingApprovals.length + 1
    const allAnswered = card.questions.length > 0 && card.questions.every((question) => {
      const picked = clarificationPicked[question.questionId] ?? []
      const custom = (clarificationCustom[question.questionId] ?? '').trim()
      return picked.length > 0 || custom !== ''
    })
    const submitLabel = card.questions[0]?.approveLabel?.trim() || '发送答案'

    const toggleOption = (questionId: string, label: string, multiSelect: boolean) => {
      setClarificationPicked((prev) => {
        const current = prev[questionId] ?? []
        const exists = current.includes(label)
        const next = multiSelect
          ? (exists ? current.filter((item) => item !== label) : [...current, label])
          : (exists ? [] : [label])
        return { ...prev, [questionId]: next }
      })
    }

    const submitClarification = async () => {
      if (onAnswerClarification === undefined || !allAnswered || busy || inFlightRef.current) return
      inFlightRef.current = true
      setBusy(true)
      setNotice(null)
      try {
        const answers: DesktopClarificationAnswer[] = card.questions.map((question) => {
          const custom = (clarificationCustom[question.questionId] ?? '').trim()
          return {
            questionId: question.questionId,
            selected: clarificationPicked[question.questionId] ?? [],
            ...(custom === '' ? {} : { custom }),
          }
        })
        const result = await onAnswerClarification(card, answers)
        if (!result.ok) {
          setNotice(
            (result.code !== null ? CLARIFICATION_REFUSAL[result.code] : undefined)
              ?? describeControlRefusal(result.code)
              ?? explainRefusal('提交答复未成功', result.code),
          )
        } else if (result.receiptState === 'pending_verification') {
          setNotice('状态待核定（已记录，未获落盘或远端版本编号前不会标记为已生效）。')
        } else if (result.receiptState === 'unknown') {
          setNotice('结果未知（已记录，待核对，不自动重试）。')
        }
      } finally {
        inFlightRef.current = false
        setBusy(false)
      }
    }

    const skipClarification = async () => {
      if (!canSkipClarification || onSkipClarification === undefined || busy || inFlightRef.current) return
      inFlightRef.current = true
      setBusy(true)
      setNotice(null)
      try {
        const outcome = await onSkipClarification(card)
        if (outcome && !outcome.ok) {
          setNotice(describeControlRefusal(outcome.code) ?? explainRefusal('跳过问题未生效', outcome.code))
        }
      } finally {
        inFlightRef.current = false
        setBusy(false)
      }
    }

    return <section ref={dockRef} className="sage-action-dock action-dock-levitating sage-chat-card-l2 sage-clarification-card"
      data-dock-kind="clarification"
      data-request-id={card.requestId}
      data-tone="brand"
      role="region"
      aria-label="需要你补充说明"
      tabIndex={-1}
      onKeyDown={blockEscape}>
      <div className="sage-chat-card-head">
        <strong><Icon name="chat" size={14} /> 需要你补充说明</strong>
        <span className="sage-tone-badge" data-tone="brand">{`第 ${String(positionIndex)} / ${String(totalPending)} 项`}</span>
      </div>
      {card.questions.map((question) => {
        const selected = clarificationPicked[question.questionId] ?? []
        const customText = clarificationCustom[question.questionId] ?? ''
        return <div key={question.questionId} className="clarification-question">
          {question.header !== null && question.header !== '' ? <div className="clarification-header">{question.header}</div> : null}
          <p className="clarification-prompt">{question.question}</p>
          {question.detail !== null && question.detail !== '' ? <p className="clarification-detail">{question.detail}</p> : null}
          {question.options.length > 0
            ? <div className="clarification-options">
              {question.options.map((option, index) => {
                const isSelected = selected.includes(option.label)
                const badge = String.fromCharCode(65 + index)
                return onAnswerClarification !== undefined
                  ? <button key={option.label} type="button"
                    className={isSelected ? 'clarification-option selected' : 'clarification-option'}
                    aria-label={`选择 ${option.label}`}
                    aria-pressed={isSelected}
                    onClick={() => toggleOption(question.questionId, option.label, question.multiSelect)}>
                    <span className="clarification-badge">{badge}</span>
                    <span>{option.label}</span>
                    {option.description !== null && option.description !== '' ? <span className="clarification-detail">{option.description}</span> : null}
                  </button>
                  : <div key={option.label} className="clarification-option">
                    <span className="clarification-badge">{badge}</span>
                    <span>{option.label}</span>
                    {option.description !== null && option.description !== '' ? <span className="clarification-detail">{option.description}</span> : null}
                  </div>
              })}
            </div>
            : null}
          {onAnswerClarification !== undefined
            ? <textarea className="clarification-custom"
              rows={2}
              aria-label={`补充说明 ${question.question}`}
              placeholder="补充你的具体要求…"
              value={customText}
              onChange={(event) => {
                const nextValue = event.currentTarget.value
                setClarificationCustom((prev) => ({ ...prev, [question.questionId]: nextValue }))
              }} />
            : null}
        </div>
      })}
      <details className="sage-tech-detail" data-tech-detail="true">
        <summary>展开原始诊断详情</summary>
        <span>{`requestId:${card.requestId}`}</span>
      </details>
      {notice !== null ? <p className="control-note" role="status">{notice}</p> : null}
      {onAnswerClarification !== undefined || (canSkipClarification && onSkipClarification !== undefined)
        ? <div className="clarification-footer control-actions">
          {canSkipClarification && onSkipClarification !== undefined
            ? <button type="button" className="text-button" disabled={busy}
              onClick={() => { void skipClarification() }}>跳过</button>
            : null}
          {onAnswerClarification !== undefined
            ? <button type="button" className="primary-button" aria-label={submitLabel} disabled={!allAnswered || busy}
              onClick={() => { void submitClarification() }}>{submitLabel}</button>
            : null}
        </div>
        : null}
    </section>
  }

  // Priority 4: lapsed request notice
  if (activeLapsed.length > 0) {
    const item = activeLapsed[0]!
    const acknowledge = () => {
      setDismissedLapsedIds((prev) => new Set([...prev, item.requestId]))
      onAcknowledgeLapsed?.(item)
    }
    return <section ref={dockRef} className="sage-action-dock action-dock-levitating sage-chat-card-l2"
      data-dock-kind="lapsed"
      data-tone="warning"
      role="region"
      aria-label="请求已失效"
      tabIndex={-1}
      onKeyDown={blockEscape}>
      <div className="sage-chat-card-head">
        <strong><Icon name="clock" size={14} /> 这项请求已失效</strong>
        <span className="sage-tone-badge" data-tone="warning">已失效</span>
      </div>
      <p className="control-note">
        {item.lapse === 'stopped' ? '当前执行已停止，该确认请求已自动失效，无需继续处理。' : '会话状态已更新，该确认请求已过期，不会再产生效果。'}
      </p>
      <details className="sage-tech-detail" data-tech-detail="true">
        <summary>展开原始诊断详情</summary>
        <span>{`requestId:${item.requestId} · tool:${item.toolName}`}</span>
      </details>
      <div className="control-actions">
        <button type="button" className="primary-button" onClick={acknowledge}>知道了</button>
      </div>
    </section>
  }

  // Standalone estimate panel when no higher-priority dock item is active
  if (estimate !== null && estimate !== undefined) {
    return <section ref={dockRef} className="sage-action-dock action-dock-levitating sage-chat-card-l2"
      data-dock-kind="estimate"
      data-tone="brand"
      role="region"
      aria-label="范围与消耗估算"
      tabIndex={-1}
      onKeyDown={blockEscape}>
      <SessionEstimatePanel estimate={estimate} {...estimateProps} />
    </section>
  }

  return null
}
