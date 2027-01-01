import type { ReactNode } from 'react'

import { isReviewFullyClear } from '../../../../domain/evo-contracts.js'
import type { ContentReviewReportDTO, DiagnosticAction, EvidenceOccurrenceRef } from '../../../../domain/evo-contracts.js'
import { Icon } from '../ui/icons.js'
import type {
  CommandResultNode,
  ConversationNode,
  DeliveryAcceptanceNode,
  FailureAction,
  ReviewReportNode,
} from './session-assembly.js'
import { SessionArtifactCard, SessionArtifactGroup, type SessionArtifactNode } from './session-artifact-card.js'
import { BusinessActionGroup } from './BusinessActionGroup.js'
import { CommerceDiagnosticsCard } from './CommerceDiagnosticsCard.js'
import { DeterministicCalculatorCard } from './DeterministicCalculatorCard.js'
import { SessionSentimentWorkflowCard } from './session-sentiment-workflow-card.js'
import { MarketInsightsCard } from './MarketInsightsCard.js'
import { ContentReviewCard } from './content-review-card.js'
import { ReviewReportsSection } from './review-reports-section.js'
import { ModelQueueCard } from './session-control-sections.js'
import { SessionFailureCard } from './session-failure-card.js'
import { SessionParallelSubRunsCard } from './session-parallel-subruns.js'
import { SessionReceiptLine } from './session-receipt-line.js'
import { SessionSuggestions } from './session-suggestions.js'
import { SessionTurnStatus } from './session-turn-status.js'
import { WorkbenchThreadEntry } from './artifact-stage-pane.js'
import { DeliverableSummaryCard } from './deliverable/deliverable-cards.js'

/**
 * X-C06 + CUX-04 (ADR-0546 §4.4 / ADR-0585 §5): unified 13-kind card registry.
 * Every ConversationNode kind dispatches here; unknown kinds warn once in dev and render null.
 */

export interface RenderNodeContext {
  /** Answer/user bodies reuse the existing renderer components until CUX-08 migrates them. */
  readonly renderUser?: (node: Extract<ConversationNode, { kind: 'user' }>) => ReactNode
  readonly renderAnswer?: (node: Extract<ConversationNode, { kind: 'answer' }>) => ReactNode
  readonly renderDeliveryAcceptance?: (node: DeliveryAcceptanceNode) => ReactNode
  readonly renderReviewReport?: (node: ReviewReportNode) => ReactNode
  readonly onFailureAction?: (action: FailureAction, node: Extract<ConversationNode, { kind: 'failure' }>) => void
  readonly onRecoverFailurePrompt?: () => void
  readonly onFocusActionDock?: () => void
  readonly onArtifactPreview?: (artifactRef: string) => void
  readonly onArtifactOpen?: (artifactRef: string) => void
  readonly onSelectSubRun?: (subSessionId: string) => void
  readonly matterRef?: string
  readonly onVerifyQueue?: () => void
  readonly onWithdrawReceipt?: (requestId: string) => void
  readonly onSelectSuggestion?: (text: string) => void
  /** UI-T14: the controlled seam into the ActionDock; absent = ready actions stay disabled. */
  readonly onBusinessAction?: (action: DiagnosticAction) => void
  /** UI-T17: documents loaded in the current view; refs outside it degrade to 查看原文档. */
  readonly visibleDocIds?: ReadonlySet<string>
  readonly onOpenDocument?: (docId: string) => void
  readonly onOpenDocumentRef?: (ref: EvidenceOccurrenceRef) => void
  /** UI-T18: the controlled write path for 采用全部; absence keeps the button disabled. */
  readonly onApplyContentReview?: (report: ContentReviewReportDTO) => Promise<ContentReviewReportDTO | null>
  readonly currentDraft?: string
  readonly onLoadEarlierHistory?: (beforeSeq: number) => void
}

function DeliveryAcceptanceSummaryCard({ node }: { readonly node: DeliveryAcceptanceNode }): ReactNode {
  const tone = node.view.verdict === 'accepted' || node.view.verdict === 'locked'
    ? 'success'
    : node.view.verdict === 'returned' || node.view.verdict === 'unavailable'
      ? 'warning'
      : 'brand'
  return <section className="sage-chat-card-l2 sage-delivery-card"
    data-node-kind="delivery-acceptance"
    data-tone={tone}
    aria-label="交付验收概览">
    <div className="sage-chat-card-head">
      <strong><Icon name="check" size={14} /> 待您验收的成果</strong>
      <span className="sage-tone-badge" data-tone={tone}>
        {node.view.verdict === 'accepted' ? '已验收'
          : node.view.verdict === 'locked' ? '已锁定'
            : node.view.verdict === 'returned' ? '已退回修改'
              : node.view.verdict === 'unavailable' ? '服务暂不可用'
                : '待确认'}
      </span>
    </div>
    <p className="control-note">{node.view.summary}</p>
    {node.view.items.length > 0
      ? <ul className="workspace-list">
        {node.view.items.map((item) => <li key={item.name} className="matter-row">
          <span>{item.name}</span>
          <span className="sage-tone-badge" data-tone={item.state === 'ready' ? 'success' : item.state === 'absent' ? 'warning' : 'brand'}>
            {item.state === 'ready' ? '可预览' : item.state === 'absent' ? '已不在原位置' : '正在确认'}
          </span>
        </li>)}
      </ul>
      : null}
    {node.view.techDetail !== undefined && node.view.techDetail !== null && node.view.techDetail !== ''
      ? <details className="sage-tech-detail" data-tech-detail="true">
        <summary>展开原始诊断详情</summary>
        <span>{node.view.techDetail}</span>
      </details>
      : null}
  </section>
}

function ReviewReportSummaryCard({ node }: { readonly node: ReviewReportNode }): ReactNode {
  const { report, findings } = node.view
  const pendingCount = findings.filter((item) => item.status === 'pending').length
  const appliedCount = findings.filter((item) => item.status === 'applied').length
  const cleared = pendingCount === 0
    && /通过|完整覆盖|无风险/u.test(report.verdict)
    && !/部分|未核实|未发现|待|需修改|风险/u.test(report.verdict)
  const warn = pendingCount > 0 || /部分|未|待|需修改|风险/u.test(report.verdict)
  return <section className="sage-chat-card-l2 sage-review-card"
    data-node-kind="review-report"
    data-tone="brand"
    aria-label="内容合规审核">
    <div className="sage-chat-card-head">
      <strong><Icon name="eye" size={14} /> {node.view.title ?? '内容合规审核'}</strong>
      <span className="sage-tone-badge" data-tone={cleared ? 'success' : warn ? 'warning' : 'neutral'}>
        {report.verdict}
      </span>
    </div>
    <p className="control-note">
      {`共发现 ${String(findings.length)} 项建议（待处理 ${String(pendingCount)} 项 · 已应用 ${String(appliedCount)} 项）`}
    </p>
    {node.view.techDetail !== undefined && node.view.techDetail !== null && node.view.techDetail !== ''
      ? <details className="sage-tech-detail" data-tech-detail="true">
        <summary>展开原始诊断详情</summary>
        <span>{node.view.techDetail}</span>
      </details>
      : null}
  </section>
}

function CommandResultCard({ node }: { readonly node: CommandResultNode }): ReactNode {
  return <section className="sage-chat-card-l1" data-node-kind="command-result" data-command-status={node.status}>
    <div className="sage-chat-card-head">
      <strong><Icon name="code" size={14} /> {node.title}</strong>
    </div>
    <p className="control-note">{node.body}</p>
    {node.techDetail !== undefined && node.techDetail !== null && node.techDetail !== ''
      ? <details className="sage-tech-detail" data-tech-detail="true">
        <summary>展开原始诊断详情</summary>
        <span>{node.techDetail}</span>
      </details>
      : null}
  </section>
}

export function renderNode(node: ConversationNode, ctx: RenderNodeContext = {}): ReactNode {
  switch (node.kind) {
    case 'turn-status':
      return <SessionTurnStatus node={node}
        {...(ctx.onFocusActionDock === undefined ? {} : { onFocusActionDock: ctx.onFocusActionDock })} />
    case 'receipt':
      return <SessionReceiptLine node={node}
        {...(ctx.onWithdrawReceipt === undefined ? {} : { onWithdraw: ctx.onWithdrawReceipt })} />
    case 'failure':
      return <SessionFailureCard node={node}
        {...(ctx.onFailureAction === undefined ? {} : { onAction: ctx.onFailureAction })}
        {...(ctx.onRecoverFailurePrompt === undefined ? {} : { onRecoverPrompt: ctx.onRecoverFailurePrompt })} />
    case 'artifact':
      return <SessionArtifactCard node={node}
        {...(ctx.onArtifactPreview === undefined ? {} : { onPreview: ctx.onArtifactPreview })}
        {...(ctx.onArtifactOpen === undefined ? {} : { onOpen: ctx.onArtifactOpen })} />
    case 'parallel-subruns':
      return <SessionParallelSubRunsCard
        sessionId={node.subRuns.parentSessionId}
        {...(ctx.matterRef === undefined ? {} : { matterRef: ctx.matterRef })}
        executing={node.executing}
        initialSubRuns={node.subRuns}
        {...(ctx.onSelectSubRun === undefined ? {} : { onSelectSession: ctx.onSelectSubRun })} />
    case 'delivery-acceptance':
      return ctx.renderDeliveryAcceptance !== undefined
        ? ctx.renderDeliveryAcceptance(node)
        : <DeliveryAcceptanceSummaryCard node={node} />
    case 'review-report':
      return ctx.renderReviewReport !== undefined
        ? ctx.renderReviewReport(node)
        : <ReviewReportSummaryCard node={node} />
    case 'model-queue':
      return <ModelQueueCard queue={node.queue}
        {...(ctx.onVerifyQueue === undefined ? {} : { onVerify: ctx.onVerifyQueue })} />
    case 'command-result':
      return <CommandResultCard node={node} />
    case 'business-actions':
      return <BusinessActionGroup actions={node.actions}
        {...(ctx.onBusinessAction === undefined ? {} : { onInvoke: ctx.onBusinessAction })} />
    case 'commerce-diagnostics': {
      const missingCount = Object.values(node.diagnostics.coreMetrics).filter((cell) => cell.state === 'missing').length
      return (
        <WorkbenchThreadEntry
          kind="workbench-a08c"
          title="独立站经营诊断"
          subtitle="事实度量 · 模型推断隔离"
          summary={missingCount > 0 ? `${String(missingCount)} 项数据源未接入 · 禁止前端估算` : '全部核心指标已接入'}
          tone={missingCount > 0 ? 'warning' : 'success'}
          payload={{ kind: 'workbench-a08c', diagnostics: node.diagnostics, onInvoke: ctx.onBusinessAction }}
        >
          <CommerceDiagnosticsCard diagnostics={node.diagnostics}
            {...(ctx.onBusinessAction === undefined ? {} : { onInvoke: ctx.onBusinessAction })} />
        </WorkbenchThreadEntry>
      )
    }
    case 'market-insights': {
      const hasConflict = node.items.some((item) => item.evidenceLevel === 'conflict')
      const hasSpeculative = node.items.some((item) => item.evidenceLevel === 'speculative')
      return (
        <WorkbenchThreadEntry
          kind="workbench-a08d"
          title="市场洞察证据板"
          subtitle="四级证据隔离 · 原文联动"
          summary={`共 ${String(node.items.length)} 条洞察${hasConflict ? ' · 含冲突对照' : hasSpeculative ? ' · 含经验推测' : ''}`}
          tone={hasConflict ? 'danger' : hasSpeculative ? 'warning' : 'success'}
          payload={{
            kind: 'workbench-a08d',
            items: node.items,
            visibleDocIds: ctx.visibleDocIds,
            onOpenDocument: ctx.onOpenDocument,
            onOpenDocumentRef: ctx.onOpenDocumentRef,
          }}
        >
          <MarketInsightsCard items={node.items}
            {...(ctx.visibleDocIds === undefined ? {} : { visibleDocIds: ctx.visibleDocIds })}
            {...(ctx.onOpenDocument === undefined ? {} : { onOpenDocument: ctx.onOpenDocument })}
            {...(ctx.onOpenDocumentRef === undefined ? {} : { onOpenDocumentRef: ctx.onOpenDocumentRef })} />
        </WorkbenchThreadEntry>
      )
    }
    case 'content-review': {
      const requiresLvhengGate = node.report.riskSummary === 'has_risk'
        && node.report.proposals.some((proposal) => /律衡|uwg|医疗|禁词|绝对化|零细菌|合规/iu.test(proposal.ruleCitation))
      const fullyClear = isReviewFullyClear(node.report)
      return (
        <WorkbenchThreadEntry
          kind="workbench-s23"
          title="内容审核报告"
          subtitle="合规差异对照 · 定位替换"
          summary={`共 ${String(node.report.proposals.length)} 条改写建议${requiresLvhengGate ? ' · 待律衡复核' : fullyClear ? ' · 未发现已知风险' : ''}`}
          tone={requiresLvhengGate ? 'warning' : fullyClear ? 'success' : 'neutral'}
          payload={{
            kind: 'workbench-s23',
            report: node.report,
            ...(requiresLvhengGate ? { complianceGate: { reviewedByLvheng: false } } : {}),
            onApplyAll: ctx.onApplyContentReview,
          }}
        >
          {requiresLvhengGate ? (
            <section className="review-section" aria-label="内容审核">
              <ContentReviewCard
                report={node.report}
                complianceGate={{ reviewedByLvheng: false }}
                {...(ctx.onApplyContentReview === undefined ? {} : { onApplyAll: ctx.onApplyContentReview })}
              />
            </section>
          ) : (
            <ReviewReportsSection contentReview={node.report}
              {...(ctx.onApplyContentReview === undefined ? {} : { onApplyContentReview: ctx.onApplyContentReview })} />
          )}
        </WorkbenchThreadEntry>
      )
    }
    case 'deterministic-calculator': {
      const abstainCount = node.card.invocations.filter((item) => item.verdict === 'INDETERMINATE_MISSING_INPUT').length
      const failCount = node.card.invocations.filter((item) => item.verdict === 'FAIL').length
      return (
        <WorkbenchThreadEntry
          kind="workbench-a08f"
          title={node.card.title ?? '确定性核算工作台'}
          subtitle="精准计算 · 缺参诚实弃权"
          summary={`${String(node.card.invocations.length - abstainCount)} 项已直出${abstainCount > 0 ? ` · ${String(abstainCount)} 项缺参待补` : ''}`}
          tone={abstainCount > 0 ? 'warning' : failCount > 0 ? 'danger' : 'success'}
          payload={{ kind: 'workbench-a08f', card: node.card, onSuggest: ctx.onSelectSuggestion }}
        >
          <DeterministicCalculatorCard card={node.card}
            {...(ctx.onSelectSuggestion === undefined ? {} : { onSuggest: ctx.onSelectSuggestion })} />
        </WorkbenchThreadEntry>
      )
    }
    case 'store-sentiment':
      return (
        <WorkbenchThreadEntry
          kind="workbench-a08e"
          title={node.card.title}
          subtitle="三档结算 · 律衡复核"
          summary={node.card.initialSafeReplaced === true ? '律衡复核通过 · 可复制与导出' : '律衡复核中 · 导出与复制已锁定'}
          tone={node.card.initialSafeReplaced === true ? 'success' : 'warning'}
          payload={{ kind: 'workbench-a08e', card: node.card, onSuggest: ctx.onSelectSuggestion }}
        >
          <SessionSentimentWorkflowCard card={node.card}
            {...(ctx.onSelectSuggestion === undefined ? {} : { onSuggest: ctx.onSelectSuggestion })} />
        </WorkbenchThreadEntry>
      )
    case 'deliverable-view':
      return (
        <WorkbenchThreadEntry
          kind="workbench-deliverable"
          title={node.view.title}
          subtitle="只读交付视图 · 证据护照"
          summary={node.view.summary ?? `共 ${String(node.view.blocks.length)} 个交付积木`}
          tone={node.view.tone}
          payload={{ kind: 'workbench-deliverable', view: node.view, onSuggest: ctx.onSelectSuggestion }}
        >
          <DeliverableSummaryCard view={node.view} />
        </WorkbenchThreadEntry>
      )
    case 'user':
      return ctx.renderUser === undefined ? null : ctx.renderUser(node)
    case 'answer':
      return ctx.renderAnswer === undefined ? null : ctx.renderAnswer(node)
    case 'suggestions':
      return <SessionSuggestions items={node.items}
        {...(ctx.currentDraft === undefined ? {} : { currentDraft: ctx.currentDraft })}
        {...(ctx.onSelectSuggestion === undefined ? {} : { onSelectSuggestion: ctx.onSelectSuggestion })} />
    case 'history-gap':
      if (ctx.onLoadEarlierHistory === undefined) return null
      return <div className="sage-chat-card-l0" data-node-kind="history-gap">
        <button type="button" className="text-button" onClick={() => ctx.onLoadEarlierHistory?.(node.beforeSeq)}>
          {node.hiddenCount !== undefined && node.hiddenCount > 0
            ? `展开更早 ${String(node.hiddenCount)} 条对话记录`
            : '展开更早对话记录'}
        </button>
      </div>
    default: {
      const unknownKind = (node as { readonly kind?: unknown }).kind
      if (process.env.NODE_ENV !== 'production') {
        console.warn(`[session-card-registry] unregistered node kind: ${String(unknownKind ?? 'unknown')} — nothing rendered`)
      }
      return null
    }
  }
}

/** Renders an ordered node list and groups consecutive artifact cards (>3 auto-collapse). */
export function renderConversationNodes(nodes: readonly ConversationNode[], ctx: RenderNodeContext = {}): readonly ReactNode[] {
  const output: ReactNode[] = []
  let index = 0
  while (index < nodes.length) {
    const current = nodes[index]!
    if (current.kind === 'artifact') {
      const batch: SessionArtifactNode[] = [current]
      while (index + 1 < nodes.length && nodes[index + 1]!.kind === 'artifact') {
        index += 1
        batch.push(nodes[index] as SessionArtifactNode)
      }
      output.push(<SessionArtifactGroup
        key={`artifact-group:${batch[0]!.key}`}
        nodes={batch}
        {...(ctx.onArtifactPreview === undefined ? {} : { onPreview: ctx.onArtifactPreview })}
        {...(ctx.onArtifactOpen === undefined ? {} : { onOpen: ctx.onArtifactOpen })} />)
    } else {
      const rendered = renderNode(current, ctx)
      if (rendered !== null) {
        output.push(<div key={current.key} className="sage-node-slot" data-node-kind={current.kind}>{rendered}</div>)
      }
    }
    index += 1
  }
  return output
}
