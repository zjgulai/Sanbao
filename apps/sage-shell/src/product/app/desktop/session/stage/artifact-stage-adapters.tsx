import type { ReactNode } from 'react'

import type { DeliverableViewNormalizedV1 } from '../../../../../domain/deliverable-view-types.js'
import type {
  CommerceDiagnosticsDTO,
  ContentReviewReportDTO,
  DeterministicCalculatorCardDTO,
  DiagnosticAction,
  EvidenceOccurrenceRef,
  MarketInsightItemDTO,
  StoreSentimentSessionCardDTO,
} from '../../../../../domain/evo-contracts.js'
import type { DesktopReviews } from '../../client/client.js'
import { StatusDot } from '../../ui/atelier-primitives.js'
import type { DesktopToolResults } from '../session.js'
import type {
  ArtifactStageKind,
  ArtifactStageRequest,
} from '../artifact-stage-pane.js'
import { CommerceDiagnosticsCard } from '../CommerceDiagnosticsCard.js'
import { ContentReviewCard, type ContentReviewComplianceGate } from '../content-review-card.js'
import { DeterministicCalculatorCard } from '../DeterministicCalculatorCard.js'
import { MarketInsightsCard } from '../MarketInsightsCard.js'
import { SessionSentimentWorkflowCard } from '../session-sentiment-workflow-card.js'
import { DeliverableStageView } from '../deliverable/deliverable-cards.js'

export type WorkbenchStageKind =
  | 'workbench-a08f'
  | 'workbench-a08e'
  | 'workbench-a08c'
  | 'workbench-a08d'
  | 'workbench-s23'
  | 'workbench-deliverable'
  | 'multimodal-stage'

export type WorkbenchStagePayload =
  | {
      readonly kind: 'workbench-a08f'
      readonly card: DeterministicCalculatorCardDTO
      readonly onSuggest?: ((text: string) => void) | undefined
    }
  | {
      readonly kind: 'workbench-a08e'
      readonly card: StoreSentimentSessionCardDTO
      readonly appeal?: unknown
      readonly onSuggest?: ((text: string) => void) | undefined
    }
  | {
      readonly kind: 'workbench-a08c'
      readonly diagnostics: CommerceDiagnosticsDTO
      readonly onInvoke?: ((action: DiagnosticAction) => void) | undefined
      readonly title?: string | undefined
    }
  | {
      readonly kind: 'workbench-a08d'
      readonly items: readonly MarketInsightItemDTO[]
      readonly visibleDocIds?: ReadonlySet<string> | undefined
      readonly onOpenDocument?: ((docId: string) => void) | undefined
      readonly onOpenDocumentRef?: ((ref: EvidenceOccurrenceRef) => void) | undefined
      readonly title?: string | undefined
    }
  | {
      readonly kind: 'workbench-s23'
      readonly report: ContentReviewReportDTO
      readonly complianceGate?: ContentReviewComplianceGate | undefined
      readonly onApplyAll?: ((report: ContentReviewReportDTO) => Promise<ContentReviewReportDTO | null>) | undefined
      readonly title?: string | undefined
    }
  | {
      readonly kind: 'workbench-deliverable'
      readonly view: DeliverableViewNormalizedV1
      readonly onSuggest?: ((text: string) => void) | undefined
    }

export interface StageAdapterHeader {
  readonly title: string
  readonly subtitle: string
  readonly tabLabel: string
}

export function isWorkbenchStageKind(kind: ArtifactStageKind): kind is WorkbenchStageKind {
  return kind === 'workbench-a08f'
    || kind === 'workbench-a08e'
    || kind === 'workbench-a08c'
    || kind === 'workbench-a08d'
    || kind === 'workbench-s23'
    || kind === 'workbench-deliverable'
    || kind === 'multimodal-stage'
}

export function resolveStageAdapterHeader(
  kind: ArtifactStageKind,
  fallbackTitle?: string,
): StageAdapterHeader {
  switch (kind) {
    case 'workbench-a08f':
      return { title: '确定性核算工作台', subtitle: '精准计算 · 缺参诚实弃权', tabLabel: '核算' }
    case 'workbench-a08e':
      return { title: '情绪交付与合规门禁', subtitle: '三档结算 · 律衡复核', tabLabel: '情绪' }
    case 'workbench-a08c':
      return { title: '独立站经营诊断', subtitle: '事实度量 · 模型推断隔离', tabLabel: '诊断' }
    case 'workbench-a08d':
      return { title: '市场洞察证据板', subtitle: '四级证据隔离 · 原文联动', tabLabel: '洞察' }
    case 'workbench-s23':
      return { title: '内容审核报告', subtitle: '合规差异对照 · 定位替换', tabLabel: '审核' }
    case 'workbench-deliverable':
      return { title: fallbackTitle ?? '只读交付视图', subtitle: '只读交付视图 · 证据护照', tabLabel: '交付视图' }
    case 'multimodal-stage':
      return { title: fallbackTitle ?? '多模态分析舞台', subtitle: '全宽图表、表格与标注视图', tabLabel: '视图' }
    case 'companion-browser':
      return { title: '受控伴随浏览器', subtitle: '独立隔离沙盒 · 零 iframe', tabLabel: '浏览器' }
    case 'parallel-subruns':
      return { title: '并行执行指挥板', subtitle: '多专家并行子任务', tabLabel: '并行任务' }
    case 'artifact':
      return { title: fallbackTitle ?? '实时交付舞台', subtitle: '交付物与运行现场', tabLabel: '交付物' }
  }
}

export interface StageAdapterResolveDeps {
  readonly toolResults?: DesktopToolResults | null | undefined
  readonly reviews?: DesktopReviews | undefined
  readonly onSuggest?: ((text: string, forceAppend?: boolean) => void) | undefined
  readonly onBusinessAction?: ((action: DiagnosticAction) => void) | undefined
  readonly onApplyContentReview?: ((report: ContentReviewReportDTO) => Promise<ContentReviewReportDTO | null>) | undefined
}

function findCardFromToolResults<K extends string>(
  toolResults: DesktopToolResults | null | undefined,
  cardKind: K,
): unknown | undefined {
  if (toolResults === undefined || toolResults === null || toolResults.state !== 'read') return undefined
  for (let i = toolResults.results.length - 1; i >= 0; i -= 1) {
    const result = toolResults.results[i]!
    if (result.state === 'read' && result.businessCard?.kind === cardKind) return result.businessCard
  }
  return undefined
}

const CARD_KIND_BY_STAGE: Partial<Readonly<Record<ArtifactStageKind, string>>> = {
  'workbench-a08f': 'deterministic-calculator',
  'workbench-a08e': 'store-sentiment',
  'workbench-a08c': 'commerce-diagnostics',
  'workbench-a08d': 'market-insights',
  'workbench-s23': 'content-review',
  'workbench-deliverable': 'deliverable-view',
}

function resolvePayloadFromDeps(
  kind: ArtifactStageKind,
  request: ArtifactStageRequest,
  deps: StageAdapterResolveDeps,
): WorkbenchStagePayload | undefined {
  if (request.payload?.kind === kind) return request.payload
  const cardKind = CARD_KIND_BY_STAGE[kind]
  const found = cardKind ? findCardFromToolResults(deps.toolResults, cardKind) as Record<string, unknown> | undefined : undefined
  if (!found) return undefined
  const onSuggest = deps.onSuggest ? (text: string) => deps.onSuggest!(text) : undefined
  switch (kind) {
    case 'workbench-a08f':
      return found.card ? { kind, card: found.card as DeterministicCalculatorCardDTO, onSuggest } : undefined
    case 'workbench-a08e':
      return found.card ? { kind, card: found.card as StoreSentimentSessionCardDTO, onSuggest } : undefined
    case 'workbench-a08c':
      return found.diagnostics ? { kind, diagnostics: found.diagnostics as CommerceDiagnosticsDTO, onInvoke: deps.onBusinessAction } : undefined
    case 'workbench-a08d':
      return found.items ? { kind, items: found.items as readonly MarketInsightItemDTO[] } : undefined
    case 'workbench-s23': {
      const report = found.report as ContentReviewReportDTO | undefined
      if (!report) return undefined
      const gate = report.riskSummary === 'has_risk'
        && report.proposals.some((p) => /律衡|uwg|医疗|禁词|绝对化|零细菌|合规/iu.test(p.ruleCitation))
      return { kind, report, ...(gate ? { complianceGate: { reviewedByLvheng: false } } : {}), onApplyAll: deps.onApplyContentReview }
    }
    case 'workbench-deliverable':
      return found.view ? { kind, view: found.view as DeliverableViewNormalizedV1, onSuggest } : undefined
    default:
      return undefined
  }
}

export function renderStageAdapterContent(
  activeKind: ArtifactStageKind,
  request: ArtifactStageRequest,
  deps: StageAdapterResolveDeps,
): ReactNode {
  if (activeKind === 'multimodal-stage') {
    return request.customBody ?? (
      <p className="control-note" role="status">{request.summary ?? '当前暂无可展开的多模态视图。'}</p>
    )
  }
  const payload = resolvePayloadFromDeps(activeKind, request, deps)
  if (payload === undefined) {
    return (
      <div className="voucher-card-s2" role="status">
        <StatusDot tone="neutral" label="当前会话暂无可展开的工作台数据。" />
      </div>
    )
  }
  switch (payload.kind) {
    case 'workbench-a08f': {
      const suggest = payload.onSuggest ?? (deps.onSuggest ? (text: string) => deps.onSuggest!(text) : undefined)
      return <DeterministicCalculatorCard card={payload.card} inStage={true} {...(suggest === undefined ? {} : { onSuggest: suggest })} />
    }
    case 'workbench-a08e':
      return <SessionSentimentWorkflowCard card={payload.card} inStage={true} appeal={payload.appeal} {...(payload.onSuggest === undefined ? {} : { onSuggest: payload.onSuggest })} />
    case 'workbench-a08c':
      return <CommerceDiagnosticsCard diagnostics={payload.diagnostics} inStage={true} {...(payload.title === undefined ? {} : { title: payload.title })} {...(payload.onInvoke === undefined ? {} : { onInvoke: payload.onInvoke })} />
    case 'workbench-a08d':
      return <MarketInsightsCard items={payload.items} inStage={true} {...(payload.title === undefined ? {} : { title: payload.title })} {...(payload.visibleDocIds === undefined ? {} : { visibleDocIds: payload.visibleDocIds })} {...(payload.onOpenDocument === undefined ? {} : { onOpenDocument: payload.onOpenDocument })} {...(payload.onOpenDocumentRef === undefined ? {} : { onOpenDocumentRef: payload.onOpenDocumentRef })} />
    case 'workbench-s23':
      return <ContentReviewCard report={payload.report} inStage={true} {...(payload.title === undefined ? {} : { title: payload.title })} {...(payload.complianceGate === undefined ? {} : { complianceGate: payload.complianceGate })} {...(payload.onApplyAll === undefined ? {} : { onApplyAll: payload.onApplyAll })} />
    case 'workbench-deliverable': {
      const suggest = payload.onSuggest ?? (deps.onSuggest ? (text: string) => deps.onSuggest!(text) : undefined)
      return <DeliverableStageView view={payload.view} {...(suggest === undefined ? {} : { onSuggest: suggest })} />
    }
  }
}
