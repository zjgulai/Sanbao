import type { DesktopArtifactCard, DesktopReviewFinding, DesktopReviewReport } from '../client/client.js'
import type { DeliverableViewNormalizedV1 } from '../../../../domain/deliverable-view-types.js'
import type { CommerceDiagnosticsDTO, ContentReviewReportDTO, DeterministicCalculatorCardDTO, DiagnosticAction, MarketInsightItemDTO, StoreSentimentSessionCardDTO } from '../../../../domain/evo-contracts.js'
import type { DesktopSubRuns } from '../lifecycle-actions.js'
import type { DesktopTurnStream } from './session-turns.js'
import type { SessionStreamReasoningBlock } from './session-transport.js'
import type { DesktopModelQueue, DesktopToolResults, DesktopTurnProcess } from './session.js'

export type NodeStatus =
  | { readonly type: 'running' }
  | { readonly type: 'requires-action'; readonly reason: 'approval' | 'clarification' }
  | { readonly type: 'complete' }
  | { readonly type: 'incomplete'; readonly reason: 'stopped' | 'error' | 'unknown' | 'stream-broken' }

export interface TurnStats {
  readonly durationMs: number | null
  readonly sourcesRead: number | null
  readonly artifactsMade: number | null
  readonly stepCount: number | null
}

export interface StepItem {
  readonly callId: string
  readonly verb: string
  readonly target: string | null
  readonly state: 'running' | 'done' | 'failed'
  readonly detailRef: string
  readonly techDetail?: string
  readonly hunks?: readonly { readonly old: string | null; readonly new: string | null }[]
}

export type FailureAction = 'retry' | 'verify' | 'open-settings'

export interface FailureCopyNode {
  readonly title: string
  readonly body: string
  readonly action: string
}

export interface SessionArtifactItem {
  readonly artifactRef: string
  readonly title: string
  readonly artifactType: string
  readonly state: 'ready' | 'absent' | 'unconfirmed'
  readonly bytes?: number | null
  readonly summary?: string | null
  readonly techDetail?: string | null
}

export interface DeliveryAcceptanceViewModel {
  readonly matterRef?: string | null
  readonly summary: string
  readonly verdict: 'pending' | 'accepted' | 'returned' | 'locked' | 'unavailable'
  readonly items: readonly { readonly name: string; readonly state: 'ready' | 'absent' | 'unconfirmed' }[]
  readonly techDetail?: string | null
}

export interface ReviewReportViewModel {
  readonly report: DesktopReviewReport
  readonly findings: readonly DesktopReviewFinding[]
  readonly title?: string
  readonly techDetail?: string | null
}

export type ParallelSubRunsNode = {
  readonly kind: 'parallel-subruns'
  readonly key: string
  readonly turn: number | null
  readonly subRuns: Extract<DesktopSubRuns, { readonly state: 'read' }>
  readonly executing: boolean
}

export type DeliveryAcceptanceNode = {
  readonly kind: 'delivery-acceptance'
  readonly key: string
  readonly turn: number | null
  readonly view: DeliveryAcceptanceViewModel
}

export type ReviewReportNode = {
  readonly kind: 'review-report'
  readonly key: string
  readonly turn: number | null
  readonly view: ReviewReportViewModel
}

export type ModelQueueNode = {
  readonly kind: 'model-queue'
  readonly key: string
  readonly turn: number | null
  readonly queue: DesktopModelQueue
}

export type CommandResultNode = {
  readonly kind: 'command-result'
  readonly key: string
  readonly turn: number | null
  readonly command: string
  readonly title: string
  readonly body: string
  readonly status: 'ok' | 'info' | 'warning' | 'error'
  readonly techDetail?: string | null
}

export type BusinessActionsNode = {
  readonly kind: 'business-actions'
  readonly key: string
  readonly turn: number | null
  readonly actions: readonly DiagnosticAction[]
}

export type CommerceDiagnosticsNode = {
  readonly kind: 'commerce-diagnostics'
  readonly key: string
  readonly turn: number | null
  readonly diagnostics: CommerceDiagnosticsDTO
}

export type MarketInsightsNode = {
  readonly kind: 'market-insights'
  readonly key: string
  readonly turn: number | null
  readonly items: readonly MarketInsightItemDTO[]
}

export type ContentReviewNode = {
  readonly kind: 'content-review'
  readonly key: string
  readonly turn: number | null
  readonly report: ContentReviewReportDTO
}

export type DeterministicCalculatorNode = {
  readonly kind: 'deterministic-calculator'
  readonly key: string
  readonly turn: number | null
  readonly card: DeterministicCalculatorCardDTO
}

export type StoreSentimentNode = {
  readonly kind: 'store-sentiment'
  readonly key: string
  readonly turn: number | null
  readonly card: StoreSentimentSessionCardDTO
}

export type DeliverableViewNode = {
  readonly kind: 'deliverable-view'
  readonly key: string
  readonly turn: number | null
  readonly view: DeliverableViewNormalizedV1
}

export type ConversationNode =
  | { readonly kind: 'user'; readonly key: string; readonly requestId: string | null; readonly text: string; readonly attachments: readonly { readonly attachmentId: string; readonly name: string; readonly bytes: number }[]; readonly version: number | null; readonly flatIndex?: number }
  | { readonly kind: 'turn-status'; readonly key: string; readonly turn: number | null; readonly status: NodeStatus; readonly headline: string; readonly stats: TurnStats; readonly steps: readonly StepItem[]; readonly reasoning?: readonly SessionStreamReasoningBlock[] }
  | { readonly kind: 'answer'; readonly key: string; readonly turn: number | null; readonly markdown: string; readonly streaming: boolean; readonly reasoning: string | null; readonly mgtAdvisor?: boolean; readonly localTokenWarning?: string | null; readonly flatIndex?: number }
  | ({ readonly kind: 'artifact'; readonly key: string; readonly turn: number | null } & SessionArtifactItem)
  | ParallelSubRunsNode
  | DeliveryAcceptanceNode
  | ReviewReportNode
  | ModelQueueNode
  | { readonly kind: 'receipt'; readonly key: string; readonly turn: number | null; readonly subject: 'approval' | 'clarification' | 'acceptance'; readonly text: string; readonly at: string | null; readonly withdrawable?: boolean; readonly requestId?: string | null; readonly receiptState?: string; readonly pendingVerification?: boolean; readonly revisionId?: string | null }
  | { readonly kind: 'failure'; readonly key: string; readonly turn: number | null; readonly copy: FailureCopyNode; readonly actions: readonly FailureAction[]; readonly techDetail?: string | null }
  | { readonly kind: 'suggestions'; readonly key: string; readonly turn: number; readonly items: readonly string[] }
  | CommandResultNode
  | BusinessActionsNode
  | CommerceDiagnosticsNode
  | MarketInsightsNode
  | ContentReviewNode
  | DeterministicCalculatorNode
  | StoreSentimentNode
  | DeliverableViewNode
  | { readonly kind: 'history-gap'; readonly key: string; readonly beforeSeq: number; readonly hiddenCount?: number }

export interface AssemblyInput {
  /** Live execution flag — the only `running` source (C1). Absent = not executing. */
  readonly executing?: boolean
  readonly turns?: readonly DesktopTurnStream[]
  /** Optional full turn list used for uncovered flat-message deduplication when `turns` is sliced (CUX-10). */
  readonly coverageTurns?: readonly DesktopTurnStream[]
  /** Flat transcript fallback: streamBroken degrades to user/answer nodes only (C10). */
  readonly messages?: readonly { readonly role: 'user' | 'assistant'; readonly text: string; readonly at?: string | null }[]
  readonly messageEditableRefs?: readonly (string | null)[]
  readonly turnProcess?: DesktopTurnProcess
  readonly lastTurnEnd?: string | null
  readonly replyError?: { readonly code: string; readonly message: string }
  readonly failureCopy?: FailureCopyNode
  readonly failureActions?: readonly FailureAction[]
  readonly streamBroken?: boolean
  /** Reply action names the wire carried (C4: retry only when the wire said retry). */
  readonly replyActions?: readonly string[]
  /** Approval receipts already settled (subject receipt nodes). */
  readonly approvalReceipts?: readonly { readonly requestId: string; readonly outcome: string | null; readonly submittedAt: string; readonly verifyOnly: boolean; readonly withdrawable?: boolean; readonly state?: string; readonly revisionId?: string | null }[]
  /** Clarification receipts already settled. */
  readonly clarificationReceipts?: readonly { readonly requestId: string; readonly acceptedCount: number; readonly submittedAt: string | null; readonly state?: 'accepted' | 'effective' | 'aborted' | 'unknown' }[]
  /** Pending wait kinds per turn — requires-action statuses (C8 semantics unchanged). */
  readonly pendingApprovals?: readonly { readonly requestId: string; readonly callId: string | null }[]
  readonly pendingClarifications?: readonly { readonly requestId: string }[]
  /** Suggestion chips the model produced for the last turn (D8; empty/absent = none). */
  readonly suggestions?: readonly string[]
  /** CUX-04: optional business card inputs and reserved slots (omitted = zero extra nodes). */
  readonly artifacts?: readonly DesktopArtifactCard[]
  readonly parallelSubRuns?: DesktopSubRuns | null
  readonly deliveryAcceptance?: DeliveryAcceptanceViewModel | null
  readonly reviewReport?: ReviewReportViewModel | null
  readonly modelQueue?: DesktopModelQueue | null
  readonly commandResult?: { readonly command: string; readonly title: string; readonly body: string; readonly status?: 'ok' | 'info' | 'warning' | 'error'; readonly techDetail?: string | null } | null
  /** UI-T14: backend-issued controlled actions; omitted = zero extra nodes. */
  readonly diagnosticActions?: readonly DiagnosticAction[] | null
  /** UI-T16: storefront diagnostics DTO; omitted = zero extra nodes. */
  readonly commerceDiagnostics?: CommerceDiagnosticsDTO | null
  /** UI-T17: market insight items; omitted or empty = zero extra nodes. */
  readonly marketInsights?: readonly MarketInsightItemDTO[] | null
  /** UI-T18: content review report DTO; omitted = zero extra nodes. */
  readonly contentReview?: ContentReviewReportDTO | null
  /** A08f: deterministic cross-border calculator card DTO; omitted = zero extra nodes. */
  readonly deterministicCalculator?: DeterministicCalculatorCardDTO | null
  /** T-W6-01: the typed tool-results projection. Structured business cards ride their own
   *  `businessCard` slot; malformed payloads were already degraded to a fallback field upstream. */
  readonly toolResults?: DesktopToolResults | null
  readonly historyGap?: { readonly beforeSeq: number; readonly hiddenCount?: number } | null
  readonly mgtAdvisor?: boolean
  readonly localTokenWarning?: string | null
  readonly failureTechDetail?: string | null
}
