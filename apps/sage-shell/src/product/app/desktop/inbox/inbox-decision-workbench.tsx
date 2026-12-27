import { useEffect, useRef, useState, type ReactNode } from 'react'

import type { DesktopMatterListItem } from '../client/client.js'
import { decideDesktopAcceptance, type DesktopAcceptanceDecideOutcome } from '../lifecycle-actions.js'
import { MATTER_TRIGGER_LABEL } from '../matter/matter-trigger-copy.js'
import type { DesktopApprovalCard, DesktopApprovalReceipt } from '../session/session.js'
import { answerDesktopApproval, describeControlRefusal, type SessionControlResult } from '../session/session-controls.js'
import { StatusDot } from '../ui/atelier-primitives.js'
import { formatRelativeTime } from '../ui/relative-time.js'
import { explainRefusal } from '../ui/reason-copy.js'

function formatReceiptTimeHm(iso: string): string {
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return '刚刚'
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(parsed)
  return parts
}

/**
 * app_48: Split-pane Inbox Decision Workbench inspector card.
 */

const CHANNEL_LABEL: Record<string, string> = { feishu: '飞书', wecom: '企业微信', dingtalk: '钉钉', telegram: 'Telegram' }

function urgencyBadgeFor(item: DesktopMatterListItem): { readonly label: string; readonly tone: 'danger' | 'warning' | 'brand' } {
  if (item.triggers.some((t) => t.kind === 'attempt-failed')) return { label: '异常待重试', tone: 'danger' }
  if (item.triggers.some((t) => t.kind === 'attempt-unknown')) return { label: '结果未知', tone: 'warning' }
  if (item.triggers.some((t) => t.kind === 'pending-inputs')) return { label: '待你决定', tone: 'warning' }
  return { label: '待我处理', tone: 'brand' }
}

export interface InboxDecisionPaneProps {
  readonly item: DesktopMatterListItem
  readonly index: number
  readonly total: number
  readonly pendingApproval?: DesktopApprovalCard | null | undefined
  readonly approvalReceipts?: readonly DesktopApprovalReceipt[] | undefined
  readonly onAnswerApproval?: ((matterRef: string, requestId: string, outcome: 'allowed-once' | 'rejected') => Promise<SessionControlResult>) | undefined
  readonly onDecideAcceptance?: ((request: { readonly matterRef: string; readonly outcome: 'accepted' | 'returned'; readonly reason: string; readonly artifactVersion: string | null; readonly lock?: boolean }) => Promise<DesktopAcceptanceDecideOutcome>) | undefined
  readonly onOpenMatter?: (matterRef: string) => void
  readonly onIgnoreAndNext: (itemId: string) => void
  readonly onApproveAndNext?: ((itemId: string) => void) | undefined
  readonly onDecisionAdvance?: ((itemId: string) => void) | undefined
  readonly focusTick?: number | undefined
  readonly onPrev: () => void
  readonly onNext: () => void
}

export function InboxDecisionPane({
  item,
  index,
  total,
  pendingApproval,
  approvalReceipts,
  onAnswerApproval,
  onDecideAcceptance,
  onOpenMatter,
  onIgnoreAndNext,
  onApproveAndNext,
  onDecisionAdvance,
  focusTick = 0,
  onPrev,
  onNext,
}: InboxDecisionPaneProps): ReactNode {
  const paneRef = useRef<HTMLElement | null>(null)
  const [busyOutcome, setBusyOutcome] = useState<'allowed-once' | 'rejected' | 'accepted' | 'returned' | null>(null)
  const [returnOpen, setReturnOpen] = useState(false)
  const [returnReason, setReturnReason] = useState('')
  const [approvalStatus, setApprovalStatus] = useState<{ readonly itemId: string; readonly requestId: string; readonly text: string } | null>(null)
  const [acceptanceStatus, setAcceptanceStatus] = useState<{ readonly itemId: string; readonly text: string } | null>(null)
  useEffect(() => {
    if (focusTick > 0) paneRef.current?.focus({ preventScroll: true })
  }, [focusTick, item.itemId])
  useEffect(() => {
    setReturnOpen(false)
    setReturnReason('')
  }, [item.itemId])

  const badge = urgencyBadgeFor(item)
  const openable = onOpenMatter !== undefined && item.matterRef !== null && item.lifecycle === 'active'
  const updated = formatRelativeTime(item.updatedAt)
  const activeApproval = pendingApproval !== null && pendingApproval !== undefined && item.matterRef !== null
    ? pendingApproval
    : null
  const answerApprovalFn = onAnswerApproval ?? answerDesktopApproval
  const decideAcceptanceFn = onDecideAcceptance ?? decideDesktopAcceptance
  const hasAcceptanceCandidate = item.matterRef !== null && item.acceptanceCandidateCount > 0
  const currentApprovalStatus = activeApproval !== null && approvalStatus !== null && approvalStatus.itemId === item.itemId && approvalStatus.requestId === activeApproval.requestId
    ? approvalStatus.text
    : null
  const currentAcceptanceStatus = acceptanceStatus !== null && acceptanceStatus.itemId === item.itemId
    ? acceptanceStatus.text
    : null

  const advanceAfterDecision = (): void => {
    if (onDecisionAdvance !== undefined) onDecisionAdvance(item.itemId)
    else if (onApproveAndNext !== undefined) onApproveAndNext(item.itemId)
    else onIgnoreAndNext(item.itemId)
  }

  const submitInlineApproval = async (outcome: 'allowed-once' | 'rejected', advanceAfter = false): Promise<void> => {
    if (activeApproval === null || item.matterRef === null || busyOutcome !== null) return
    setBusyOutcome(outcome)
    try {
      const res = await answerApprovalFn(item.matterRef, activeApproval.requestId, outcome)
      if (res.ok) {
        setApprovalStatus({
          itemId: item.itemId,
          requestId: activeApproval.requestId,
          text: outcome === 'allowed-once' ? '已记录批准执行，待后续核对回执。' : '已拒绝该动作，不会执行。',
        })
        if (advanceAfter) advanceAfterDecision()
      } else {
        setApprovalStatus({
          itemId: item.itemId,
          requestId: activeApproval.requestId,
          text: describeControlRefusal(res.code) ?? explainRefusal('审批提交未生效', res.code ?? 'approval-refused'),
        })
      }
    } finally {
      setBusyOutcome(null)
    }
  }

  const submitInlineAcceptance = async (outcome: 'accepted' | 'returned'): Promise<void> => {
    if (!hasAcceptanceCandidate || item.matterRef === null || busyOutcome !== null) return
    const reasonText = outcome === 'accepted' ? '收件台快捷验收通过' : returnReason.trim()
    if (outcome === 'returned' && reasonText === '') {
      setAcceptanceStatus({ itemId: item.itemId, text: '请先填写退回修改原因。' })
      return
    }
    setBusyOutcome(outcome)
    try {
      const result = await decideAcceptanceFn({
        matterRef: item.matterRef,
        outcome,
        reason: reasonText,
        artifactVersion: null,
        ...(outcome === 'accepted' ? { lock: true } : {}),
      })
      if (result.kind === 'saved') {
        setAcceptanceStatus({
          itemId: item.itemId,
          text: outcome === 'accepted' ? '已验收通过并锁定版本。' : '已退回修改并记录原因。',
        })
        setReturnOpen(false)
        setReturnReason('')
        advanceAfterDecision()
      } else if (result.kind === 'refused') {
        setAcceptanceStatus({
          itemId: item.itemId,
          text: explainRefusal('验收提交未生效', result.code, '；未写入任何决定。'),
        })
      } else {
        setAcceptanceStatus({
          itemId: item.itemId,
          text: '验收服务暂时不可用，未写入任何决定。',
        })
      }
    } finally {
      setBusyOutcome(null)
    }
  }

  const decisionPointText = activeApproval !== null
    ? (activeApproval.businessAction?.label ?? activeApproval.reason ?? activeApproval.summary?.action ?? activeApproval.toolName)
    : item.triggers[0] !== undefined
      ? (MATTER_TRIGGER_LABEL[item.triggers[0].kind] ?? item.triggers[0].kind)
      : '审阅当前事项进展并确认后续推进动作'
  const sageDefaultSuggestion = activeApproval !== null
    ? `Sage 默认建议：确认「${activeApproval.summary?.target ?? item.title}」影响范围后单次放行，随后切至下一待决项。`
    : item.acceptanceCandidateCount > 0
      ? 'Sage 默认建议：当前已生成候选交付物，优先进入会话核对并拍板验收。'
      : 'Sage 默认建议：若暂无需人工干预，可忽略并推进下一条待决事项。'
  const remoteImReceipts = (approvalReceipts ?? []).filter((r) => r.via === 'remote-im')
  const latestRemoteReceipt = remoteImReceipts[0] ?? null
  const remoteChannelName = item.inbox?.source.channelType === 'wecom' ? '企业微信' : '飞书'

  return (
    <aside ref={paneRef} tabIndex={-1} className="inbox-decision-pane" aria-label="收件决策详情" data-selected-item={item.itemId}>
      <div className="sage-chat-card-head">
        <span className="sage-tone-badge" data-tone={badge.tone}>{badge.label}</span>
        <div className="inbox-decision-meta">
          <span className="control-note">{`${String(index + 1)} / ${String(total)}`}</span>
          <button
            type="button"
            className="text-button"
            aria-label="上一条收件"
            disabled={total <= 1}
            onClick={onPrev}
          >
            上一项
          </button>
          <button
            type="button"
            className="text-button"
            aria-label="下一条收件"
            disabled={total <= 1}
            onClick={onNext}
          >
            下一项
          </button>
        </div>
      </div>

      <h3>{item.title}</h3>
      <div className="inbox-decision-meta">
        <span className="control-item-badge">{item.workspaceTitle ?? '未关联工作区'}</span>
        {item.inbox !== undefined
          ? <span className="control-note">{`${CHANNEL_LABEL[item.inbox.source.channelType] ?? item.inbox.source.channelType} · ${item.inbox.source.senderName}`}</span>
          : null}
        {updated !== null ? <span className="control-note tnum">{updated}</span> : null}
        {item.acceptanceCandidateCount > 0
          ? <span className="control-item-badge tnum">{`候选成果 ${String(item.acceptanceCandidateCount)} 项`}</span>
          : null}
        {latestRemoteReceipt !== null ? (
          <span className="inbox-remote-im-badge" data-remote-approval-provenance="remote-im">
            <StatusDot
              tone="success"
              label={`通过${remoteChannelName}远程${latestRemoteReceipt.outcome === 'rejected' ? '驳回' : '批准'} · ${formatReceiptTimeHm(latestRemoteReceipt.submittedAt)}`}
            />
          </span>
        ) : null}
      </div>

      <div className="inbox-triage-summary inbox-impact-well" aria-label="每日 3 分钟拍板摘要">
        <div className="inbox-triage-row">
          <span className="composer-advanced-label">一句话决策点</span>
          <strong>{decisionPointText}</strong>
        </div>
        <p className="control-note inbox-triage-suggestion">{sageDefaultSuggestion}</p>
        <div className="inbox-triage-impact-bar" aria-label="影响面对比条">
          <span className="inbox-triage-impact-side" data-impact="positive">收益面 · 解除当前卡点并恢复推进</span>
          <span className="inbox-triage-impact-side" data-impact="boundary">影响边界 · 仅单次授权或当前待办对象</span>
        </div>
      </div>

      {item.triggers.length > 0
        ? <ul className="workspace-list" aria-label="待决定触发详情">
          {item.triggers.map((trigger, idx) => (
            <li key={`${trigger.ref}:${String(idx)}`} className="matter-row">
              <span>{MATTER_TRIGGER_LABEL[trigger.kind] ?? trigger.kind}</span>
              {trigger.count !== null ? <span className="control-item-badge">{`${String(trigger.count)} 项`}</span> : null}
            </li>
          ))}
        </ul>
        : null}

      {item.inbox !== undefined
        ? <div className="sage-quote-details" aria-label="外部渠道来源详情">
          <span className="composer-advanced-label">外部来源</span>
          <p className="control-note">
            {`${CHANNEL_LABEL[item.inbox.source.channelType] ?? item.inbox.source.channelType} · 发送人：${item.inbox.source.senderName}`}
          </p>
          {item.inbox.assignee !== null
            ? <p className="control-note">{`指派给 ${item.inbox.assignee}`}</p>
            : null}
          {item.inbox.delegate !== null
            ? <p className="control-note">{`交接自 ${item.inbox.delegate}${item.inbox.handoverNote ? `（${item.inbox.handoverNote}）` : ''}`}</p>
            : null}
        </div>
        : null}

      {activeApproval !== null
        ? <div className="inbox-decision-approval" aria-label="待审批授权操作">
          <strong>{activeApproval.businessAction?.label ?? activeApproval.summary?.action ?? activeApproval.toolName}</strong>
          {activeApproval.summary?.target !== undefined ? <p className="control-note">{`影响对象：${activeApproval.summary.target}`}</p> : null}
          {activeApproval.reason !== null ? <p className="control-note">{activeApproval.reason}</p> : null}
          <div className="control-actions inbox-decision-actions">
            <button
              type="button"
              className="sg-button sg-button-secondary"
              aria-label={`拒绝执行 ${activeApproval.toolName}`}
              disabled={busyOutcome !== null}
              onClick={() => { void submitInlineApproval('rejected', true) }}
            >
              {busyOutcome === 'rejected' ? '提交中…' : '驳回'}
            </button>
            <button
              type="button"
              className="text-button"
              aria-label={`批准执行 ${activeApproval.toolName}`}
              disabled={busyOutcome !== null}
              onClick={() => { void submitInlineApproval('allowed-once', false) }}
            >
              批准执行
            </button>
            <button
              type="button"
              className="primary-button"
              aria-label={`批准并下一条 ${activeApproval.toolName}`}
              disabled={busyOutcome !== null}
              onClick={() => { void submitInlineApproval('allowed-once', true) }}
            >
              {busyOutcome === 'allowed-once' ? '提交中…' : '批准并执行'}
            </button>
          </div>
          {currentApprovalStatus !== null ? <p className="control-note" role="status">{currentApprovalStatus}</p> : null}
        </div>
        : null}

      {hasAcceptanceCandidate
        ? <div className="inbox-decision-acceptance" aria-label="待验收交付物">
          <strong>{`待验收成果（${String(item.acceptanceCandidateCount)} 项）`}</strong>
          <p className="control-note">可在收件台直接完成验收并推进下一条；不会离开当前队列。</p>
          <div className="control-actions">
            <button
              type="button"
              className={activeApproval === null ? 'primary-button' : 'text-button'}
              aria-label={`验收通过并下一条 ${item.title}`}
              disabled={busyOutcome !== null}
              onClick={() => { void submitInlineAcceptance('accepted') }}
            >
              {busyOutcome === 'accepted' ? '提交中…' : '验收通过并下一条'}
            </button>
            <button
              type="button"
              className="text-button"
              aria-expanded={returnOpen}
              aria-label={`退回修改 ${item.title}`}
              disabled={busyOutcome !== null}
              onClick={() => setReturnOpen((open) => !open)}
            >
              退回修改
            </button>
          </div>
          {returnOpen ? (
            <div className="inbox-return-form">
              <input
                type="text"
                aria-label="退回修改原因"
                placeholder="填写需要修改的地方…"
                value={returnReason}
                disabled={busyOutcome !== null}
                onChange={(event) => setReturnReason(event.currentTarget.value)}
              />
              <button
                type="button"
                className="text-button"
                aria-label="确认退回并下一条"
                disabled={busyOutcome !== null}
                onClick={() => { void submitInlineAcceptance('returned') }}
              >
                {busyOutcome === 'returned' ? '提交中…' : '确认退回并下一条'}
              </button>
            </div>
          ) : null}
          {currentAcceptanceStatus !== null ? <p className="control-note" role="status">{currentAcceptanceStatus}</p> : null}
        </div>
        : null}

      <div className="control-actions">
        <button
          type="button"
          className={activeApproval === null && !hasAcceptanceCandidate ? 'primary-button' : 'text-button'}
          aria-label={`在决策台进入事项 ${item.title}`}
          disabled={!openable}
          onClick={() => {
            if (openable && item.matterRef !== null) onOpenMatter(item.matterRef)
          }}
        >
          进入会话处理
        </button>
        <button
          type="button"
          className="text-button"
          aria-label={`忽略并看下一项 ${item.title}`}
          onClick={() => onIgnoreAndNext(item.itemId)}
        >
          忽略并看下一项
        </button>
      </div>
      <p className="control-note">按 J / K 切换上下条待决定事项。</p>
    </aside>
  )
}
