/** WT-02D.0.1 contracts: the main-owned /.sage/* service surface. */
import type { DiscussionRecord, IssueRecord, ProjectRecord, WorkItemRecord } from '../domain/collaboration.js'
import type { AutomationContentKind, AutomationWorkflowRef } from '../domain/automation-workflow.js'
import type { McpToolClass } from '../base/mcp-tool-classifier.js'
import type { SageViewState } from '../product/contracts.js'
import type { SageMatterViewState } from '../product/view-state.js'
import type { SageActionIntentV2, SageDispatchIntent } from './command-contracts.js'
import type { ActionConfirmationCard, ActionCostEstimate } from './action-confirmations.js'
export type { ActionCostEstimate } from './action-confirmations.js'
import type { DeliverableViewNormalizedV1 } from '../domain/deliverable-view-types.js'
import type {
  CommerceDiagnosticsDTO,
  ConnectorSystemCategory,
  ContentReviewReportDTO,
  DeterministicCalculatorCardDTO,
  DiagnosticAction,
  KnowledgeCoverageSummaryDTO,
  MarketInsightItemDTO,
  StoreSentimentSessionCardDTO,
} from '../domain/evo-contracts.js'
import type {
  ProjectionReadAdmissionResult,
  ProjectionReadIntent,
  ProjectionReadScope,
} from './projection-read-admission.js'

export interface CallerBinding {
  readonly correlation: string
  readonly frameGeneration?: number
  readonly sessionRef?: string | null
  readonly readPolicyBound?: boolean
}

/** CTX-01B: the only active-context facts that may leave Electron main. Actor identity, login
 * session and trusted workspace root are deliberately absent. */
export type ActiveMatterContextStatus =
  | { readonly state: 'unavailable'; readonly contextGeneration: null }
  | { readonly state: 'inactive'; readonly contextGeneration: number }
  | {
      readonly state: 'active'
      readonly contextGeneration: number
      readonly matterId: string
      readonly revisionId: string
      readonly workspaceRef: string
      readonly frameGeneration: number
    }

export interface ActiveMatterSelectionRequest {
  /** Candidate only. Electron main independently resolves revision, access, environment and session. */
  readonly matterId: string
  /** Optimistic CAS token from the latest state projection; it is not authority. */
  readonly expectedContextGeneration: number
}

export type ActiveMatterSelectionOutcome =
  | { readonly state: 'selected'; readonly context: Extract<ActiveMatterContextStatus, { readonly state: 'active' }> }
  | {
      readonly state: 'refused'
      /** P0-5-T2a: `policy-provider-unavailable` is carried through from the kernel so the
       *  renderer can tell "no policy provisioned" apart from "no identity/context". Collapsing
       *  it into `active-context-unavailable` (the pre-T2a behaviour) loses that distinction. */
      readonly code: 'active-context-unavailable' | 'active-context-denied' | 'active-context-stale' | 'policy-provider-unavailable'
      readonly retryable: boolean
    }

export type ServiceUnavailableReason = 'identity-unavailable' | 'authenticated'

/**
 * Ticket 001 (US-117~121): one command result, classified once by main so the surface can pick an
 * entry. `not-ready` is deliberately its own state: a readiness denial is not a failure and must not
 * offer 重试 even when the pipeline marks the code retryable.
 */
export type ServiceCommandOutcome = 'not-ready' | 'unknown' | 'failed' | 'settled'

export interface ServiceCommandStatus {
  readonly correlation: string
  readonly outcome: ServiceCommandOutcome
  /** Machine code only; readable wording is the surface's own table, so no path or secret can ride along. */
  readonly code: string | null
  readonly retryable: boolean
}

export interface AuthStatus {
  readonly status: 'signed-in' | 'signed-out' | 'pending'
  readonly displayName: string | null
}

/** Ticket 030 (US-155~158): capability facts classified once by main so the surface cannot merge
 *  "declared", "live-effective" and "available" into one word.
 *  An entry is `enabled` only when the live roster row carries no failure; a failed row stays
 *  `configured-not-enabled` and the base's own free text is dropped here — the surface gets a code. */
export interface CapabilityEntry {
  readonly id: string
  readonly state: 'enabled' | 'configured-not-enabled'
  readonly reason: 'preset-failed-to-activate' | null
}

export interface CapabilityStatus {
  /** Where the rows came from; the surface prints this label instead of implying a market API. */
  readonly source: 'runtime-effective'
  /** false ⇒ the roster could not be verified: the surface must say 未核验 with this reason. */
  readonly observed: boolean
  readonly reason: 'observation-not-read' | 'registry-service-absent' | 'invalid-roster' | 'observation-failed' | null
  readonly agentPresets: readonly CapabilityEntry[]
  /** External capability / market surface has no provider yet: not wired, never "disabled". */
  readonly external: { readonly state: 'not-wired'; readonly reason: 'capability-registry-unavailable' }
}

/** Ticket 017 (US-043/044/047): the model-config view. Structure and state only — never a value,
 *  never a secret, and never a secret's key path. `saved` and `connectivityTest` are deliberately
 *  two fields: saving a config never proves the provider answers. */
export interface ModelConfigNamespace {
  readonly ns: string
  readonly revision: number
  /** `live` needs no restart; `restart` does — the surface words these differently. */
  readonly applies: 'live' | 'restart'
  readonly saved: 'user' | 'base-only' | 'none'
  readonly secrets: { readonly set: number; readonly total: number }
}

/** A17: per-route aggregates over the run telemetry ledger (device-local, read-only). */
export interface RouteMetricsBucketView {
  readonly route: string
  readonly turns: number
  readonly turnsWithoutTokens: number
  readonly failedTurns: number
  readonly inputTokens: number
  readonly outputTokens: number
  readonly cacheReadTokens: number
  readonly cacheWriteTokens: number
  readonly firstAt: string
  readonly lastAt: string
  /** ADR-0504: raw failure codes, most frequent first (at most 5); only `error` turns with a
   *  structured code appear here. Never summed with `failedTurns`. */
  readonly failuresByCode: readonly { readonly code: string, readonly turns: number }[]
  /** Distinct codes beyond the cap — named, never silently dropped. */
  readonly failureCodesOmitted: number
}

export interface RouteMetricsView {
  readonly routes: readonly RouteMetricsBucketView[]
  /** Turns the ledger holds without a route — reported, never folded into one. */
  readonly unattributedTurns: number
}

export interface AgentPresetMetricsBucketView {
  readonly agentPreset: string
  readonly turns: number
  readonly turnsWithoutTokens: number
  readonly failedTurns: number
  readonly inputTokens: number
  readonly outputTokens: number
  readonly cacheReadTokens: number
  readonly cacheWriteTokens: number
  readonly firstAt: string
  readonly lastAt: string
  readonly failuresByCode: readonly { readonly code: string, readonly turns: number }[]
  readonly failureCodesOmitted: number
}

export interface AgentPresetMetricsView {
  readonly presets: readonly AgentPresetMetricsBucketView[]
  readonly unattributedTurns: number
}

export interface ModelConfigStatus {
  readonly source: 'settings-describe'
  readonly state: 'read' | 'unavailable'
  readonly reason: 'bridge-unavailable' | 'bridge-refused' | 'not-plain-data' | 'not-read' | null
  readonly writable: boolean | null
  readonly hasDocument: boolean | null
  readonly namespaces: readonly ModelConfigNamespace[]
  readonly connectivityTest: 'untested'
  /** A17: absent when the producer predates the field; null when the ledger is unreadable. */
  readonly routeMetrics?: RouteMetricsView | null
  /** NA-01: per-preset aggregate over the same local telemetry ledger; null when unreadable. */
  readonly agentPresetMetrics?: AgentPresetMetricsView | null
  /** A17 ①: the per-preset routing rules, when the producer can read them. */
  readonly routing?: { readonly state: 'read', readonly rules: readonly unknown[] } | { readonly state: 'unavailable' }
}

export interface ServiceStatus {
  readonly status: 'unavailable'
  readonly reason: ServiceUnavailableReason
  readonly auth: AuthStatus
  readonly correlation: string
  /** The last command this main-owned service ran for the caller, or null when nothing has been dispatched. */
  readonly command: ServiceCommandStatus | null
}

/** Ticket 010: the outcome of one adopt attempt. `cancelled` is a fact (the user closed the
 *  picker); nothing was created and nothing may be recorded for it. */
export type WorkspaceAdoptOutcome =
  | { readonly state: 'adopted'; readonly workspaceId: string; readonly path: string; readonly title: string }
  | { readonly state: 'cancelled' }
  | { readonly state: 'refused'; readonly code: string }

/** WSX-06 (ADR-0587 D2): existing workspace metadata surfaced when `workspace/pick` hits an already-adopted path. */
export interface WorkspacePickExisting {
  readonly workspaceId: string
  readonly title: string
  readonly icon?: string
  readonly color?: string
  readonly description?: string
}

/** WSX-06 (ADR-0587 D2): read-only directory preview outcome from `POST /.sage/workspace/pick`. */
export type WorkspacePickOutcome =
  | {
      readonly state: 'picked'
      readonly candidateToken: string
      readonly suggestedTitle: string
      readonly displayPath: string
      readonly alreadyAdopted: boolean
      readonly existingWorkspace?: WorkspacePickExisting
    }
  | { readonly state: 'cancelled' }
  | { readonly state: 'refused'; readonly code: string }

export type WorkspaceAdoptRequest =
  | { readonly mode: 'unassigned' }
  | { readonly candidateToken: string }

/** Ticket 012: the workspace list as folded from the base's `workspace/follow` stream. */
export interface WorkspaceListStatus {
  readonly source: 'workspace-follow'
  readonly state: 'read' | 'unavailable'
  readonly reason: 'not-read' | 'bridge-host-not-ready' | 'bridge-provider-unavailable' | 'bridge-provider-failed'
    | 'bridge-result-not-plain-data' | 'bridge-stream-overflow' | 'bridge-stream-closed' | 'bridge-answer-unrecognised' | null
  /** R3: `icon` / `color` / `description` ride only when the main-owned meta store holds them. */
  readonly entries: readonly {
    readonly workspaceId: string
    readonly path: string
    readonly title: string
    readonly sessionCount: number
    readonly createdAt: string
    readonly updatedAt: string
    readonly icon?: string
    readonly color?: string
    readonly description?: string
    /** T-W1-03-DATA B3: realpath proof of `path`. Absent on the base fold — main adds it
     *  after resolving the directory, so a renderer never guesses "exists" from a string. */
    readonly pathVerification?: 'verified' | 'missing'
  }[]
  readonly order: readonly string[]
  readonly archivedSessions: number
  /** Frames delivered by the last subscription, and how many of them did not parse. */
  readonly frames: number
  readonly unapplied: number
}

/** R3: the workspace metadata a user can save. The title is NOT here — it already has one home,
 *  the base registry's rename command (`workspace/rename`), and a second writer would let the
 *  list show one title and the registry another. These three facts have no base slot and live
 *  in the main-owned meta store. At least one member must be named by a request. */
export interface WorkspaceMeta {
  readonly icon?: string
  readonly color?: string
  readonly description?: string
}

/** Ticket 012 (write half): the one mutation request the surface may ask main to run.
 *  R3 adds `meta`: save display metadata; the title still walks the base's rename command. */
export type WorkspaceMutationRequest =
  | { readonly kind: 'rename', readonly workspaceId: string, readonly title: string }
  | { readonly kind: 'delete', readonly workspaceId: string }
  | { readonly kind: 'reorder', readonly workspaceId: string, readonly beforeWorkspaceId: string | null }
  | { readonly kind: 'meta', readonly workspaceId: string, readonly meta: WorkspaceMeta }

/**
 * Ticket 012 (write half): the outcome of one mutation.
 * A settled delete means the *registration* is gone: the base keeps the directory and its logs,
 * and nothing here may read as "directory content removed" (US-064).
 */
export type WorkspaceMutationOutcome =
  | { readonly state: 'settled', readonly kind: 'rename', readonly workspaceId: string, readonly title: string }
  | { readonly state: 'settled', readonly kind: 'delete', readonly workspaceId: string }
  | { readonly state: 'settled', readonly kind: 'reorder', readonly order: readonly string[] }
  | { readonly state: 'settled', readonly kind: 'meta', readonly workspaceId: string, readonly meta: WorkspaceMeta }
  | { readonly state: 'refused', readonly kind: 'rename' | 'delete' | 'reorder' | 'meta', readonly code: string }

/** Ticket 013: one file candidate, workspace-relative — the only shape a reference may name. */
export interface FileCandidate {
  readonly name: string
  readonly path: string
  readonly bytes?: number
}

export interface FileCandidateStatus {
  readonly state: 'read' | 'refused'
  readonly code: string | null
  readonly entries: readonly FileCandidate[]
  readonly truncated: boolean
  readonly path: string
}

/** One reference record: the source plus the main-owned matter scope and version token it was created at (US-077~082). */
export interface FileReferenceRecord {
  readonly referenceId: string
  /** Main-owned scope binding; a workspace path alone cannot identify an active matter. */
  readonly matterRef: string
  readonly workspaceRoot: string
  readonly path: string
  readonly absolutePath: string
  /** Opaque freshness token as of creation; compared, never parsed, never rewritten by a later change. */
  readonly version: string
  readonly bytes?: number
  readonly createdAt: string
  readonly lastUse: 'unused' | 'live' | 'stale'
}

export type FileReferenceOutcome =
  | { readonly state: 'created', readonly code: null, readonly reference: FileReferenceRecord }
  | { readonly state: 'refused', readonly code: string, readonly reference: null }

export type FileReferenceUse =
  | {
      readonly state: 'live'
      readonly code: null
      readonly reference: FileReferenceRecord
      readonly text: string | null
      readonly offset?: number
      readonly limit?: number
      readonly lines?: number
      readonly eof?: boolean
    }
  | { readonly state: 'stale', readonly code: string, readonly reference: FileReferenceRecord, readonly text: null }
  | { readonly state: 'unknown', readonly code: string, readonly reference: null, readonly text: null }

/** Ticket 027 (US-140~145): one matter edit draft bound to the source version it was generated
 *  from. The view is controlled information only — the workspace root, the snapshot bytes and the
 *  proposed bytes stay in main; a draft existing never means the shared file changed. */
export interface EditDraftView {
  readonly draftId: string
  readonly matterRef: string
  /** Workspace-relative path and display name; the machine absolute path never crosses this view. */
  readonly path: string
  readonly name: string
  /** The user's working copy (freshly generated: equal to the source at the based version). The
   *  source snapshot itself stays in main — a later source change never leaks through here. */
  readonly proposedText: string
  /** The source version this draft was generated from — a later source change never rewrites it. */
  readonly basedVersion: string
  /** Controlled provenance: a file observation, never a raw tool payload. */
  readonly generatedBy: 'file-observation'
  readonly createdAt: string
  readonly updatedAt: string
  readonly sourceCharacters: number
  readonly proposedCharacters: number
  /** Freshness of the live source against `basedVersion`, as of the last check. */
  readonly sourceState: 'unchecked' | 'unchanged' | 'changed' | 'not-readable'
  readonly writeback: EditDraftWritebackState
}

/** Ticket 027 (US-143): the writeback is a named action; its confirmation binds this draft and
 *  the exact versions it was prepared against, and its outcome never reads "written" early. */
export type EditDraftWritebackState =
  | { readonly state: 'none' }
  | {
    readonly state: 'prepared'
    readonly confirmationId: string
    readonly preparedAt: string
    readonly targetVersion: string
    readonly currentVersion: string | null
    readonly impact: EditDraftImpact
  }
  | { readonly state: 'not-ready', readonly code: 'writeback-unavailable' }
  | { readonly state: 'refused', readonly code: string }
  | { readonly state: 'unknown', readonly code: string }
  | { readonly state: 'written', readonly receiptRef: string }
  | { readonly state: 'undone', readonly receiptRef: string }

/** Ticket 027/US-143: what a confirmed writeback would change — line counts, no content. */
export interface EditDraftImpact {
  readonly addedLines: number
  readonly removedLines: number
  readonly proposedCharacters: number
}

export interface EditDraftStatus {
  readonly state: 'read' | 'unavailable'
  readonly drafts: readonly EditDraftView[]
}

export type DraftCallerScope =
  | { readonly kind: 'no-context' }
  | { readonly kind: 'no-matter' }
  | { readonly kind: 'matter'; readonly matterRef: string }

export type EditDraftCreateOutcome =
  | { readonly state: 'created', readonly draft: EditDraftView }
  | { readonly state: 'refused', readonly code: string }

/** Main-only preparation: source bytes stay private until the admitted caller commits once. */
export type EditDraftCreatePreparation =
  | { readonly state: 'prepared', readonly commit: () => EditDraftCreateOutcome }
  | { readonly state: 'refused', readonly code: string }

/** Only edit-drafts.create may return a deferred local effect to the main read runner. */
export interface PreparedEditDraftResponse {
  readonly kind: 'edit-draft-create'
  readonly commit: () => Response
}

export type ProjectionReadValue = Response | PreparedEditDraftResponse

export type EditDraftUpdateOutcome =
  | { readonly state: 'updated', readonly draft: EditDraftView }
  | { readonly state: 'refused', readonly code: string }

/** One line of the version-bound diff; bounded, so a huge file cannot flood the surface. */
export interface EditDraftDiffLine {
  readonly kind: 'context' | 'add' | 'remove'
  readonly text: string
}

/** Ticket 027/US-141: the diff between the draft and the version it was based on — computed by
 *  Sage from content, never by Git, and always labelled with the versions it compared. */
export interface EditDraftDiff {
  readonly draftId: string
  readonly basedVersion: string
  readonly currentVersion: string | null
  readonly sourceChanged: boolean
  readonly addedLines: number
  readonly removedLines: number
  readonly lines: readonly EditDraftDiffLine[]
  readonly truncated: boolean
}

export type EditDraftDiffOutcome =
  | { readonly state: 'read', readonly diff: EditDraftDiff }
  | { readonly state: 'refused', readonly code: string }

/** US-143: the single pre-execution card (FW-023 shape) plus the impact preview beside it. */
export interface EditDraftWritebackCard {
  readonly confirmationId: string
  readonly preparedAt: string
  readonly target: { readonly matterRef: string, readonly draftId: string, readonly path: string }
  readonly action: 'writeback-source-file'
  readonly targetVersion: string
  readonly currentVersion: string | null
  readonly impact: EditDraftImpact
  readonly costEstimate: ActionCostEstimate
  readonly effect: 'not-yet-happened'
}

export type EditDraftPrepareWritebackOutcome =
  | { readonly state: 'prepared', readonly draftId: string, readonly card: EditDraftWritebackCard }
  | { readonly state: 'refused', readonly draftId: string, readonly code: string }

export type EditDraftWritebackOutcome =
  | { readonly state: 'written', readonly draftId: string, readonly receiptRef: string }
  | { readonly state: 'undone', readonly draftId: string, readonly receiptRef: string }
  | { readonly state: 'not-ready', readonly draftId: string, readonly code: 'writeback-unavailable' }
  | { readonly state: 'refused', readonly draftId: string, readonly code: string }
  | { readonly state: 'unknown', readonly draftId: string, readonly code: string }

/** T-W3-04: the isolated spreadsheet review. A change is a cell-level fact produced by main from
 *  the two workbooks it read; the surface never derives a change from a filename or a guess. */
export type ExcelCellChangeType =
  | 'added'
  | 'removed'
  | 'value-changed'
  | 'formula-changed'
  | 'value-and-formula-changed'

export interface ExcelCellChange {
  readonly sheetName: string
  readonly cellRef: string
  readonly changeType: ExcelCellChangeType
  readonly oldValue: string | null
  readonly newValue: string | null
  readonly oldFormula: string | null
  readonly newFormula: string | null
  readonly deltaText?: string
}

/** The financial red-line bar's rows. `not-evaluated` means no labelled value was found; it is
 *  never reported as a pass. Thresholds are review floors, not a claim about the business. */
export type ExcelRedlineState = 'ok' | 'warn' | 'danger' | 'not-evaluated'

export interface ExcelRedlineRow {
  readonly rule: 'gross-margin' | 'break-even-roas'
  readonly label: string
  readonly cellRef: string | null
  readonly observed: number | null
  readonly threshold: number | null
  readonly state: ExcelRedlineState
  readonly regression: boolean
  readonly observedText?: string
  readonly thresholdText?: string
}

export interface ExcelDiffReviewView {
  readonly reviewId: string
  readonly matterRef: string
  readonly fileName: string
  readonly path: string
  readonly originalSha256: string
  readonly draftSha256: string
  readonly originalBytes: number
  readonly draftBytes: number
  readonly preparedAt: string
  readonly changes: readonly ExcelCellChange[]
  readonly changeCounts: Readonly<Record<ExcelCellChangeType, number>>
  readonly redlines: readonly ExcelRedlineRow[]
  readonly truncated: boolean
}

export type ExcelDiffOpenOutcome =
  | { readonly state: 'opened', readonly review: ExcelDiffReviewView }
  | { readonly state: 'refused', readonly code: string }
  | { readonly state: 'unsupported', readonly code: string, readonly side: 'original' | 'draft' }

export type ExcelDiffReadOutcome =
  | { readonly state: 'read', readonly review: ExcelDiffReviewView }
  | { readonly state: 'refused', readonly code: string }

export interface ExcelWritebackSnapshotSummary {
  readonly snapshotId: string
  readonly reviewId: string
  readonly matterRef: string
  readonly path: string
  readonly createdAt: string
  readonly writtenAt: string
  readonly beforeSha256: string
  readonly afterSha256: string
  readonly originalSha256: string
  readonly draftSha256: string
  readonly currentDiskSha256: string | null
  readonly beforeBytes: number
  readonly afterBytes: number
  readonly changedCellsCount: number
  readonly diskConflict: boolean
  readonly undoState: 'available' | 'restored'
  readonly restoredAt: string | null
  readonly diffLines: readonly string[]
}

export interface ExcelSnapshotRowDiff {
  readonly sheetName: string
  readonly rowNumber: number
  readonly cells: readonly ExcelCellChange[]
}

export interface ExcelWritebackSnapshotDiffView {
  readonly snapshotId: string
  readonly reviewId: string
  readonly matterRef: string
  readonly path: string
  readonly createdAt: string
  readonly beforeSha256: string
  readonly afterSha256: string
  readonly currentDiskSha256: string | null
  readonly diskConflict: boolean
  readonly undoState: 'available' | 'restored'
  readonly changedCellsCount: number
  readonly changes: readonly ExcelCellChange[]
  readonly rows: readonly ExcelSnapshotRowDiff[]
  readonly diffLines: readonly string[]
  readonly truncated: boolean
}

export interface ExcelWorkbookPreviewCell {
  readonly value: string
  readonly formula: string | null
}

export interface ExcelWorkbookPreviewRow {
  readonly rowNumber: number
  readonly cells: Readonly<Record<string, ExcelWorkbookPreviewCell>>
}

export interface ExcelWorkbookPreviewSheet {
  readonly name: string
  readonly columns: readonly string[]
  readonly rows: readonly ExcelWorkbookPreviewRow[]
  readonly truncated: boolean
}

export interface ExcelWorkbookPreviewView {
  readonly path: string
  readonly fileName: string
  readonly sha256: string
  readonly bytes: number
  readonly sheets: readonly ExcelWorkbookPreviewSheet[]
}

export type ExcelDiffSnapshotsOutcome =
  | { readonly state: 'snapshots-listed', readonly snapshots: readonly ExcelWritebackSnapshotSummary[] }
  | { readonly state: 'refused', readonly code: string }

export type ExcelDiffSnapshotDiffOutcome =
  | { readonly state: 'snapshot-diff', readonly diff: ExcelWritebackSnapshotDiffView }
  | { readonly state: 'refused', readonly code: string }

export type ExcelWorkbookPreviewOutcome =
  | { readonly state: 'workbook-preview', readonly workbook: ExcelWorkbookPreviewView }
  | { readonly state: 'unsupported', readonly code: string, readonly side: 'original' }
  | { readonly state: 'refused', readonly code: string }

export type ExcelCanonicalResult = { readonly kind: 'appended' | 'replayed' | 'pending' | 'blocked' }

export type ExcelDiffWriteOutcome =
  | {
    readonly state: 'written'
    readonly receiptRef: string
    readonly revisionId?: string | null
    readonly draftSha256: string
    readonly writtenAt: string
    readonly ledger: 'recorded' | 'unavailable'
    readonly canonical?: ExcelCanonicalResult
  }
  | { readonly state: 'refused', readonly code: string }

export type ExcelRollbackOutcome =
  | {
    readonly state: 'undone'
    readonly reviewId: string
    readonly snapshotId: string
    readonly path: string
    readonly restoredSha256: string
    readonly receiptRef: string
    readonly restoredAt: string
    readonly ledger?: 'recorded' | 'unavailable'
    readonly canonical?: ExcelCanonicalResult
    readonly conflictBackupFileName?: string
  }
  | {
    readonly state: 'conflict'
    readonly code: 'excel-rollback-target-modified'
    readonly snapshotId: string
    readonly path: string
    readonly expectedAfterSha256: string
    readonly currentDiskSha256: string | null
  }
  | { readonly state: 'refused', readonly code: string }

export type ExcelDiffConfirmOutcome = ExcelDiffWriteOutcome | ExcelRollbackOutcome

export type ExcelDiffConfirmRequest =
  | { readonly reviewId: string }
  | {
    readonly action: 'rollback'
    readonly snapshotId: string
    readonly forceOverwriteConflict?: boolean
    readonly workspaceId?: string
    readonly matterRef?: string
  }

export type ExcelDiffConfirmPortRequest =
  | { readonly reviewId: string, readonly admittedMatterRef?: string }
  | {
    readonly action: 'rollback'
    readonly snapshotId: string
    readonly forceOverwriteConflict?: boolean
    readonly workspaceId?: string
    readonly admittedMatterRef?: string
  }

export type ExcelDiffDiscardOutcome =
  | { readonly state: 'discarded' }
  | { readonly state: 'refused', readonly code: string }

/** T-W3-04 + TKT-F4-04: the four local-system review acts, parsed once by the route and passed
 *  whole to the one local-system runner. `confirm` / `rollback` stay on the protected write route. */
export type ExcelDiffLocalRequest =
  | { readonly action: 'open', readonly matterRef: string, readonly path: string }
  | { readonly action: 'open-artifact', readonly artifactId: string }
  | { readonly action: 'read', readonly reviewId: string }
  | {
    readonly action: 'read'
    readonly mode: 'list-snapshots'
    readonly workspaceId?: string
    readonly path?: string
    readonly matterRef?: string
  }
  | {
    readonly action: 'read'
    readonly mode: 'snapshot-diff'
    readonly snapshotId: string
    readonly workspaceId?: string
    readonly matterRef?: string
  }
  | {
    readonly action: 'read'
    readonly mode: 'preview-workbook'
    readonly path: string
    readonly workspaceId?: string
    readonly matterRef?: string
  }
  | { readonly action: 'discard', readonly reviewId: string }

export type ExcelDiffLocalOutcome =
  | ExcelDiffOpenOutcome
  | ExcelDiffReadOutcome
  | ExcelDiffSnapshotsOutcome
  | ExcelDiffSnapshotDiffOutcome
  | ExcelWorkbookPreviewOutcome
  | ExcelDiffDiscardOutcome

/** SAGE-W4-03: the snapshot shape the clipper hands to main for archiving. Single home —
 *  `MatterClipperCapsule` (renderer) and `matter-clipper-window.ts` (main) both `import type` it
 *  from here; `sage-product-boundary` forbids the same exported type name in two files. */
export interface MatterClipperSnapshot {
  readonly sourceText: string
  readonly market: string
  readonly grossUnitPrice: number
  readonly netMarginPct: number
  readonly breakEvenRoas: number
  readonly recommendedTargetUnitCostCny: number
  readonly chargeableWeightKg: number
  readonly netProfitUnit: number
  readonly title?: string
}

/** SAGE-W4-01: the renderer-safe view of a registered store. Never carries proxy credentials,
 *  never carries the secret reference id — only the boolean that a proxy is configured. */
export interface CommerceStoreView {
  readonly storeId: string
  readonly displayName: string
  readonly platform: string
  readonly market: string
  readonly partitionName: string
  readonly proxyConfigured: boolean
}

export type CommerceStoresRequest =
  | { readonly action: 'list' }
  | {
      readonly action: 'register'
      readonly storeId: string
      readonly displayName: string
      readonly platform: string
      readonly market: string
      readonly dedicatedProxyUrl?: string
    }
  | { readonly action: 'remove', readonly storeId: string }

export type CommerceStoresOutcome =
  | { readonly state: 'listed', readonly stores: readonly CommerceStoreView[] }
  | { readonly state: 'registered', readonly store: CommerceStoreView }
  | { readonly state: 'removed', readonly storeId: string }
  | { readonly state: 'unavailable', readonly code: string }
  | { readonly state: 'refused', readonly code: string }

/** SAGE-W4-04: one freshly downloaded report as the renderer sees it: an opaque token plus
 *  safe metadata. The filesystem path stays in main. */
export interface MatterIntakeDownloadCandidate {
  readonly token: string
  readonly fileName: string
  readonly kind: string
  readonly sizeBytes: number
  readonly ageMs: number
}

export type MatterIntakeScanOutcome =
  | { readonly state: 'read', readonly candidates: readonly MatterIntakeDownloadCandidate[] }
  | { readonly state: 'no-active-matter' }
  | { readonly state: 'refused', readonly code: string }

export type MatterIntakeWriteRequest =
  | { readonly action: 'clip-archive', readonly sourceText: string, readonly title?: string }
  | { readonly action: 'downloads-import', readonly token: string }

export type MatterIntakeWriteOutcome =
  | { readonly state: 'archived', readonly relPath: string }
  | {
      readonly state: 'imported'
      readonly relPath: string
      readonly kind: string
      readonly maskedColumnCount: number
      readonly maskedCellCount: number
    }
  | { readonly state: 'refused', readonly code: string }

/** Ticket 032 (US-165~167/170/171): the Sage-owned plan as a deliverable, its step readiness,
 *  and the read-only guide/environment facts. Accepting a plan is its own fact — it never
 *  dispatches; a step runs only through its own confirmation card, and a step whose premises are
 *  not readable is BLOCKED (unknown is a block, never a failure and never a quiet pass). */
export interface PlanStepView {
  readonly stepNo: number
  readonly title: string
  /** ready → its card may be prepared; not-ready / unknown → blocked, nothing is dispatched. */
  readonly readiness: 'ready' | 'not-ready' | 'unknown'
  readonly readinessNote: string
}

export interface PlanView {
  readonly planId: string
  readonly matterRef: string
  readonly title: string
  readonly steps: readonly PlanStepView[]
  readonly state: 'draft' | 'accepted'
  /** Set only by the explicit accept act; acceptance dispatches nothing and approves no action. */
  readonly acceptedAt: string | null
  readonly createdAt: string
}

export type PlanStepOutcome =
  | { readonly state: 'prepared', readonly planId: string, readonly stepNo: number, readonly card: ActionConfirmationCard }
  | { readonly state: 'refused', readonly planId: string, readonly stepNo: number, readonly code: string }

export interface PlanStepRunView {
  readonly planId: string
  readonly stepNo: number
  readonly state: 'settled' | 'not-ready' | 'refused' | 'unknown'
  readonly code: string | null
  readonly at: string
}

export interface PlansStatus {
  readonly state: 'read' | 'unavailable'
  readonly plans: readonly PlanView[]
  /** The most recent step dispatch attempt, so the surface reads its state from the projection. */
  readonly lastStepRun: PlanStepRunView | null
}

export type PlanOutcome =
  | { readonly state: 'ok', readonly plans: PlansStatus, readonly planId: string }
  | { readonly state: 'refused', readonly code: string }

export type PlanStepExecuteOutcome =
  | { readonly state: 'settled', readonly plans: PlansStatus, readonly receiptRef: string }
  | { readonly state: 'not-ready', readonly plans: PlansStatus, readonly code: string }
  | { readonly state: 'refused', readonly plans: PlansStatus, readonly code: string }
  | { readonly state: 'unknown', readonly plans: PlansStatus, readonly code: string }

/** Ticket 031 (US-159~164): the per-matter run monitor. Four axes, each its own fact — there is
 *  deliberately NO synthesized "run status" anywhere in this shape. The steps axis reads the same
 *  session-channel projection the conversation card reads; budget/device/background have no
 *  provider in this release and say so per axis (never one merged unknown, and a missing number
 *  is `unknown` — never zero). */
export interface RunMonitorView {
  readonly state: 'read' | 'unavailable'
  readonly matterRef: string | null
  /** 步骤：the same open-turn evidence the session channel publishes (executing | idle). */
  readonly steps: {
    readonly state: 'running' | 'idle' | 'unavailable'
    readonly lastTurnEnd: string | null
    readonly observedRecords: number
    readonly reason: string | null
  }
  /** 预算／用量三态：预留、消耗、最终账单分开；缺少可核验来源时为 unknown，不以零代替。
   *  ADR-0493 D13 (A02): `consumed` 在 token-meter 投影可用时给出真实计数与时间。 */
  readonly budget: {
    readonly reserved: { readonly state: 'unknown', readonly reason: 'usage-provider-unavailable' }
    readonly consumed:
      | { readonly state: 'unknown', readonly reason: 'usage-provider-unavailable' }
      | {
          readonly state: 'read'
          readonly tokens: {
            readonly uncachedInputTokens: number
            readonly outputTokens: number
            readonly cacheReadTokens: number | null
            readonly cacheWriteTokens: number | null
          }
          readonly at: string
        }
    readonly billed: { readonly state: 'unknown', readonly reason: 'usage-provider-unavailable' }
  }
  /** 设备：离线不等于运行取消、也不等于被其他设备接管（US-161）；本版无绑定读数。 */
  readonly device: { readonly state: 'unknown', readonly reason: 'device-binding-unavailable' }
  /** 后台：执行主体在 Host 侧；面板开合是本地视图状态，不影响运行（US-160）。 */
  readonly background: { readonly state: 'unknown', readonly reason: 'background-host-unavailable' }
  /** 上下文用量与压缩：ADR-0493 D13 (A02) 读 token-meter 的启发式构成；压缩仍由 A07 提供。 */
  readonly context:
    | { readonly state: 'unknown', readonly reason: 'context-usage-unavailable', readonly compaction: 'unknown' }
    | {
        readonly state: 'read'
        readonly breakdown: { readonly systemTokens: number, readonly toolsTokens: number, readonly messageTokens: number }
        readonly pressure: { readonly pressureTokens: number | null, readonly contextWindow: number | null } | null
        readonly compaction: 'unknown'
        readonly at: string
      }
}

/** Ticket 031 (US-164, S5): one bounded, cursor-based, read-only page of a workspace run log. */
export interface RunLogLine {
  readonly no: number
  /** The line as read; a line beyond the length cap is cut and marked, never silently shortened. */
  readonly text: string
}

export type RunLogOutcome =
  | {
    readonly state: 'read'
    readonly path: string
    /** The file's version at this read; the caller passes it back to continue or to detect rotation. */
    readonly version: string
    readonly bytes?: number
    readonly fromLine: number
    readonly nextLine: number
    readonly lines: readonly RunLogLine[]
    readonly eof: boolean
    readonly truncatedLines: number
    /** Set when the caller's expected version no longer matches: the cursor is void, restart from 1. */
    readonly rotation: 'file-rotated' | null
  }
  /** Refusals carry the bridge's own code (`bridge-file-not-found` …) or the reader's own. */
  | { readonly state: 'refused', readonly code: string }

/** Ticket 029 (FW-030, US-150~154): the Sage-owned matter administration — recoverable archive,
 *  service-adjudicated rename, per-target batch. Archive retires a matter from the active list
 *  only: it never stops a run, never releases an open responsibility and never widens a read
 *  scope; the truly-destructive delete stays a separate governed flow (no entry here). */
export interface MatterArchiveEntry {
  readonly matterRef: string
  readonly archivedAt: string
  /** The declared ground the archive was accepted on; completion is declared, not verified here. */
  readonly ground: 'completed' | 'stopped'
}

export interface MatterAdminTrailRecord {
  readonly at: string
  readonly action: 'archive' | 'restore'
  readonly matterRef: string
  readonly ground: 'completed' | 'stopped' | null
}

/** The service-adjudicated rename: `effective` is the READ-BACK value, never the request. */
export interface MatterRenameView {
  readonly matterRef: string
  readonly requested: string
  readonly effective: string
  readonly at: string
}

/** One batch target's own verdict — every target gets a row; nothing is skipped silently. */
export interface MatterBatchRow {
  readonly matterRef: string
  readonly outcome: 'ok' | 'refused'
  readonly code: string | null
}

/** S2-7 (Figma 备注帧 25): the batch verb set. `archive`/`restore` are the Ticket-029
 *  administration pair and require/forbid `ground` respectively; `pin`/`unpin` and
 *  `mark-read`/`mark-unread` are the sidebar presentation facts — per-target rows, same
 *  admission family, no ground. */
export type MatterBatchOperation = 'archive' | 'restore' | 'pin' | 'unpin' | 'mark-read' | 'mark-unread'

export interface MatterBatchView {
  readonly operation: MatterBatchOperation
  readonly rows: readonly MatterBatchRow[]
  readonly okCount: number
  readonly refusedCount: number
}

export interface MatterAdminStatus {
  readonly state: 'read' | 'unavailable'
  readonly entries: readonly MatterArchiveEntry[]
  readonly trail: readonly MatterAdminTrailRecord[]
  /** The most recent rename outcome (its `effective` is the read-back value). */
  readonly rename: MatterRenameView | null
  /** The most recent batch, row by row — an all-ok batch is still just rows, never a banner. */
  readonly batch: MatterBatchView | null
}

export type MatterAdminOutcome =
  | { readonly state: 'ok', readonly status: MatterAdminStatus }
  | { readonly state: 'refused', readonly code: string }

export type MatterRenameResult =
  | { readonly state: 'renamed', readonly status: MatterAdminStatus }
  | { readonly state: 'refused', readonly code: string }

export type MatterBatchResult =
  | { readonly state: 'batch', readonly status: MatterAdminStatus }
  | { readonly state: 'refused', readonly code: string }

/** Ticket 026 (US-129/130): the visible-scope facts. Only what was read; absence keeps its note. */
export interface ReadoutVisibility {
  readonly organizationRef: string | null
  readonly organizationNote: 'read' | 'policy-unreadable'
  readonly responsiblePartyRoleRef: string | null
  readonly matterNote: 'read' | 'projection-absent'
}

/** Ticket 026 (US-134~136): one installed runtime component, as the inventory attests it. */
export interface ReadoutComponent {
  readonly identity: string
  readonly version: string
  readonly artifactDigestShort: string
}

/**
 * Ticket 026 (US-134~136): installation evidence rows plus the single boot observation.
 * `mounted` is deliberately absent: installation attestation proves bytes at activation time,
 * not a live mount, and the surface must not read one as the other (ADR-0167/0168).
 */
export interface ReadoutPlugins {
  readonly state: 'read' | 'unavailable'
  readonly code: string | null
  readonly components: readonly ReadoutComponent[]
  readonly observation: {
    readonly loaderPhase: 'active' | null
    readonly runtimeGeneration: number | null
    readonly bootIdShort: string | null
  }
}

/** ADR-0492 follow-up (B5): who produced this binary and under what signing posture, read from
 *  the packaged `sage-build.json`. `null` on the readout means no stamp exists — an unpackaged
 *  dev run — never a guessed value. */
export interface ReadoutBuildStamp {
  readonly distribution: string
  readonly trialBuild: boolean
  readonly signingMode: string
  readonly notarized: boolean
  readonly updateFeedUrl?: string
  readonly cloudCommerceBaseUrl?: string
  readonly cloudCommerceWebsiteUrl?: string
  readonly cloudStoreMcpUrl?: string
}

export type AppUpdaterState =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'up-to-date'
  | 'error'
  | 'unconfigured'
  | 'disabled-unnotarized'
  | 'unsupported'

export interface AppUpdaterStatus {
  readonly state: AppUpdaterState
  readonly currentVersion: string
  readonly availableVersion: string | null
  readonly releaseNotes: string | null
  readonly feedUrl: string | null
  readonly checkedAt: string | null
  readonly reason: string | null
  readonly downloadPercent?: number | null
}

export type AppUpdaterActionRequest =
  | { readonly action: 'status' }
  | { readonly action: 'check' }
  | { readonly action: 'install' }

export type AppUpdaterActionOutcome =
  | { readonly state: 'ok'; readonly status: AppUpdaterStatus }
  | { readonly state: 'refused'; readonly code: string; readonly status?: AppUpdaterStatus }

/** Ticket 026 (US-137~139): version identity from a verifiable source, plus the data root. */
export interface ReadoutDiagnostics {
  /** The shell's own version (`app.getVersion()`): Info.plist in a package, package.json in dev. */
  readonly appVersion: string | null
  /** The packaged build stamp, or null when no `sage-build.json` exists. */
  readonly build: ReadoutBuildStamp | null
  readonly harnessVersion: string | null
  readonly protocolVersion: string | null
  readonly profileGeneration: string | null
  readonly manifestSha256Short: string | null
  /** True only for an accepted boot: the ready event matched the pinned manifest. */
  readonly manifestVerified: boolean
  readonly dataRoot: string
  readonly lastError: { readonly code: string, readonly correlation: string } | null
  readonly updater?: AppUpdaterStatus
  /** Wave M4 (ADR-0695): optional hardware/security/audit projections riding the existing diagnostics readout. */
  readonly biometricSupported?: boolean
  readonly rootSealSummary?: import('../domain/security-display.js').RootSealReceiptSummary
  readonly orgPolicySummary?: import('../domain/security-display.js').OrgPolicySummary
  readonly c07AuditRows?: readonly import('../domain/security-display.js').C07AuditSummaryRow[]
}

/** Ticket 026 / T09 knowledge family: a real local readout or a named unavailable state.
 *  `bases` is read from $SAGE_ROOT/knowledge/bases/index.json; an absent/empty index is an
 *  honest empty list. Repo Wiki projects are ungenerated workspace rows until generation lands
 *  (C: model call); their zero counts are real counts, not placeholders. */
/** T12: one closed create request. The caller never supplies `baseId`, `documentCount` or
 *  `updatedAt` — the store mints the identity and stamps the time. */
/** A06: one import carries a whole document. The route's body cap derives from this bound. */
export const MAX_KNOWLEDGE_IMPORT_CHARS = 300_000

/** W9-B-2 / ADR-0517 D2: bounds for the skills install-extension file payload (multi-file scripts/resources). */
export const MAX_SKILL_INSTALL_FILES = 32
export const MAX_SKILL_INSTALL_FILE_CHARS = 131_072
export const MAX_SKILL_INSTALL_TOTAL_CHARS = 524_288
/** Relative in-bundle path: no leading slash, no `..` segments, portable segment charset. */
export const SKILL_INSTALL_PATH = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/u
export const MAX_KNOWLEDGE_IMPORT_BYTES = 2 * 1024 * 1024

export type KnowledgeBaseCreateRequest =
  | {
    readonly kind?: 'base-create'
    readonly name: string
    readonly scope: 'user' | 'workspace'
    readonly workspaceRefs: readonly string[]
  }
  | {
    readonly kind: 'note-append'
    readonly baseId: string
    readonly title: string
    readonly content: string
    readonly sourceRef?: string
  }
  | {
    /** A06: one picked file, chunked by main into one knowledge entry per chunk.
     *  BR-65: `sourceToken` is the opaque nonce main issued at pick time
     *  (`/.sage/knowledge/import-source-pick`); main re-reads the bound file,
     *  compares the fingerprint and uses its own read text — the submitted
     *  `text` is the preview echo, never the content authority. */
    readonly kind: 'document-import'
    readonly baseId: string
    readonly fileName: string
    readonly text: string
    readonly sourceToken: string
  }
  | {
    readonly kind: 'install-extension'
    readonly category: 'plugins' | 'skills' | 'connectors' | 'agents'
    readonly id: string
    readonly displayName: string
    readonly version?: string
    /** ADR-0517 D2 / W9-B-2: skill bundle payload — accepted only for category 'skills'.
     *  Main materializes the files under <harnessHome>/skills/<id>/ so skill-filesystem
     *  discovers them; without files the write remains a declaration receipt only.
     *  BR-65 provenance: `files` alone is byte-only and refused; a bundle must carry
     *  either `sourceToken` (main-issued at `/.sage/extensions/skill-source-pick`,
     *  re-verified per file at submit) or `catalogRef` (first-party curated bundle
     *  resolved by main). */
    readonly files?: readonly { readonly path: string, readonly content: string }[]
    readonly sourceToken?: string
    readonly catalogRef?: string
  }
  | {
    readonly kind: 'uninstall-extension'
    readonly category: 'skills' | 'connectors' | 'agents'
    readonly id: string
  }
  | {
    /** A20 / F05 (Figma 帧 39–42): toggle citation eligibility on a base or single document entry. */
    readonly kind: 'citation-toggle'
    readonly baseId: string
    readonly entryId?: string
    readonly citationEnabled: boolean
  }
  | {
    /** F07 (Figma 帧 56): non-destructive artifact version restore — mints a new version (`v<N+1>`). */
    readonly kind: 'artifact-restore-version'
    readonly artifactId: string
    readonly targetVersion: string
  }
  | {
    /** B02 + B03 (ADR-0526 + ADR-0528): governed 0.2.2-rc.5 native capabilities, commerce MCP, sandbox mode & mobile pairing update. */
    readonly kind: 'runtime-capabilities-update'
    readonly sandboxMode?: 'workspace-write' | 'read-only'
    readonly agentTeamEnabled?: boolean
    readonly worktreeIsolationEnabled?: boolean
    readonly sessionSearchEnabled?: boolean
    readonly commerceOperatorsMcpEnabled?: boolean
    readonly knowledgeRecallMcpEnabled?: boolean
    readonly companionBrowserEnabled?: boolean
    readonly mobilePairingAction?: 'mint' | 'revoke'
    readonly mobilePairingAllowLan?: boolean
  }
  | {
    /** B2: persist non-secret Embedding endpoint configuration while sealing optional API key. */
    readonly kind: 'embedding-config-update'
    readonly enabled?: boolean
    readonly baseUrl?: string
    readonly model?: string
    readonly apiKey?: string
    readonly clearApiKey?: boolean
  }
  | {
    readonly kind: 'base-rename'
    readonly baseId: string
    readonly name: string
  }
  | {
    readonly kind: 'base-delete'
    readonly baseId: string
  }
  | {
    readonly kind: 'entry-update'
    readonly baseId: string
    readonly entryId: string
    readonly title?: string
    readonly content?: string
  }
  | {
    readonly kind: 'entry-remove'
    readonly baseId: string
    readonly entryId: string
  }
  | {
    readonly kind: 'mcp-base-create'
    readonly name: string
    readonly mcpServerName: string
    readonly scope?: 'user' | 'workspace'
    readonly workspaceRefs?: readonly string[]
    readonly usageProtocol?: string
    readonly unavailableFallbackText?: string
    readonly recommendedPresetRef?: string
    readonly ownershipScope?: import('../domain/evo-contracts.js').KnowledgeOwnershipScope
    readonly sourceRange?: import('../domain/evo-contracts.js').ExternalSourceRange
  }
  | {
    readonly kind: 'mcp-base-update'
    readonly baseId: string
    readonly name?: string
    readonly mcpServerName?: string
    readonly usageProtocol?: string
    readonly unavailableFallbackText?: string
    readonly recommendedPresetRef?: string
    readonly ownershipScope?: import('../domain/evo-contracts.js').KnowledgeOwnershipScope
    readonly sourceRange?: import('../domain/evo-contracts.js').ExternalSourceRange
  }
  | {
    readonly kind: 'expert-binding-set'
    readonly expertId: string
    readonly baseId: string
    readonly role: 'primary' | 'secondary'
    readonly enabled: boolean
    readonly origin?: 'recommended' | 'user'
  }
  | {
    readonly kind: 'expert-binding-remove'
    readonly expertId: string
    readonly baseId: string
  }
  | {
    /** Wave D8.5 (69b): persistent workspace security lock & main-process passphrase verification. */
    readonly kind: 'workspace-lock'
    readonly op: 'read' | 'lock' | 'unlock' | 'set-passphrase'
    readonly reason?: string
    readonly passphrase?: string
    readonly currentPassphrase?: string
  }

/** QDR.P07 (Collaboration business objects): the one named write.
 *
 *  `kind` selects the object; every field is required for that kind, and nothing else is accepted.
 *  The caller never supplies timestamps — the store stamps them — and never supplies a status on
 *  an update: a status change is its own command so the transition graph is the only way in. */
export type CollaborationWriteRequest =
  | {
    readonly kind: 'project-create'
    readonly projectId: string
    readonly title: string
    readonly summary?: string
    readonly status?: 'backlog' | 'active' | 'review' | 'done'
  }
  | {
    readonly kind: 'project-move'
    readonly projectId: string
    readonly status: 'backlog' | 'active' | 'review' | 'done'
  }
  | {
    readonly kind: 'issue-create'
    readonly issueId: string
    readonly projectId: string
    readonly title: string
    readonly summary?: string
    readonly status?: 'backlog' | 'active' | 'review' | 'done'
  }
  | {
    readonly kind: 'issue-move'
    readonly issueId: string
    readonly status: 'backlog' | 'active' | 'review' | 'done'
  }
  | {
    readonly kind: 'discussion-create'
    readonly discussionId: string
    readonly title: string
    readonly summary?: string
  }
  | {
    readonly kind: 'discussion-move'
    readonly discussionId: string
    readonly status: 'open' | 'waiting' | 'resolved'
  }
  | {
    readonly kind: 'work-item-create'
    readonly workItemId: string
    readonly title: string
    readonly summary?: string
    readonly workItemKind: 'needs' | 'clarification' | 'updates'
    readonly meta?: string
  }

/** Figma expert directory domain (S027/S030/S032): user-created experts (`USR-` ids) and
 *  user-created teams that may mix built-in registry ids and `USR-` ids. Device-local
 *  catalogue data — a custom expert is a directory entry and never a runtime grant, and the
 *  generated registry stays the only source of built-in experts. The caller never supplies
 *  timestamps; the store stamps them. */
export type ExpertWriteRequest =
  | {
    readonly kind: 'expert-create'
    readonly name: string
    readonly role: string
    readonly duty: string
    readonly style?: string
    readonly skills?: readonly string[]
    readonly tools?: readonly string[]
    readonly knowledge?: string
    readonly group?: string | null
  }
  | {
    readonly kind: 'expert-update'
    readonly expertId: string
    readonly name?: string
    readonly role?: string
    readonly duty?: string
    readonly style?: string
    readonly skills?: readonly string[]
    readonly tools?: readonly string[]
    readonly knowledge?: string
    readonly group?: string | null
  }
  | { readonly kind: 'expert-remove'; readonly expertId: string }

export type TeamWriteRequest =
  | { readonly kind: 'team-create'; readonly name: string; readonly memberRefs: readonly string[] }
  | { readonly kind: 'team-update'; readonly teamId: string; readonly name?: string; readonly memberRefs?: readonly string[] }
  | { readonly kind: 'team-remove'; readonly teamId: string }

export type ExpertDirectoryWriteRequest = ExpertWriteRequest | TeamWriteRequest

/** Figma memory domain (S070 — 设置 › 记忆): distilled personal memory items plus the two
 *  settings knobs (自动记忆 / 记忆提炼模型). Device-local data behind local-system admission.
 *  The caller never supplies timestamps or ids; the store stamps and mints `MEM-` ids. */
/** A16 (ADR-0501): a lesson proposal derived from repeated Playbook step failures. Drafts live
 *  in `memory/proposals.json` — a file the A05 recall chain never reads — so an unpromoted
 *  proposal can never be injected into a prompt. Promotion requires an A03 regression evidence
 *  reference and appends the lesson to the memory items store. */
/** A16: the A03 runner writes its outputs under `docs/eval/runs/`; a promotion must name one
 *  such file. The app cannot read the repo (packaged installs have none), so this is the
 *  grammar an attestation must match, not a file-existence check. */
export const REGRESSION_EVIDENCE_REF = /^docs\/eval\/runs\/[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.json$/u

export type EvolutionProposalCarrier = 'memory' | 'workspace-rule' | 'skill-md' | 'model-routing'

export interface MemoryProposalView {
  readonly proposalId: string
  readonly clusterKey: string
  readonly content: string
  readonly sampleRefs: readonly string[]
  readonly status: 'draft' | 'promoted' | 'discarded'
  readonly regressionEvidenceRef: string | null
  readonly promotedMemoryId: string | null
  readonly createdAt: string
  readonly updatedAt: string
  readonly carrier?: EvolutionProposalCarrier
  readonly targetRef?: string | null
  readonly minimalDiff?: string | null
}

export type MemoryWriteRequest =
  | {
    readonly kind: 'item-create'
    readonly category: 'about-me' | 'recent-projects' | 'lessons'
    readonly content: string
    readonly source?: { readonly kind: string; readonly refId: string; readonly label: string }
  }
  | {
    readonly kind: 'item-update'
    readonly memoryId: string
    readonly category?: 'about-me' | 'recent-projects' | 'lessons'
    readonly content?: string
    readonly source?: { readonly kind: string; readonly refId: string; readonly label: string }
  }
  | { readonly kind: 'item-remove'; readonly memoryId: string }
  | { readonly kind: 'items-clear-all' }
  | { readonly kind: 'settings-update'; readonly autoMemory?: boolean; readonly distillModel?: string; readonly recallEnabled?: boolean; readonly promptOnNewMemory?: boolean }
  /** A16: one draft from a failure cluster. The store stamps the id and refuses duplicates. */
  | {
    readonly kind: 'proposal-create'
    readonly clusterKey: string
    readonly content: string
    readonly sampleRefs: readonly string[]
  }
  /** A16: the human approval act. `regressionEvidenceRef` names an A03 runner output; without
   *  it the promotion is refused — an unpassed regression cannot be promoted. */
  | { readonly kind: 'proposal-promote'; readonly proposalId: string; readonly regressionEvidenceRef: string }
  | { readonly kind: 'proposal-discard'; readonly proposalId: string }
  /** A19: human confirmation / dismissal of an auto-distilled memory candidate. */
  | { readonly kind: 'candidate-accept'; readonly candidateId: string }
  | { readonly kind: 'candidate-discard'; readonly candidateId: string }

/** Figma workspace-rules domain (帧 17 — 工作区页「规则」标签): workspace-scoped convention
 *  documents the user declares and Sage can inject into session context. Device-local data
 *  behind local-system admission, keyed by the adopted workspace's `workspaceRef`.
 *  Versions are append-only snapshots: every save and every rollback appends a new version,
 *  history is never rewritten. The caller never supplies timestamps, ids or version numbers;
 *  the store stamps and mints `WR-` ids. */
export interface WorkspaceRuleVersion {
  readonly version: number
  readonly body: string
  readonly savedAt: string
}

export interface WorkspaceRuleRecord {
  readonly ruleId: string
  readonly workspaceRef: string
  readonly title: string
  readonly body: string
  readonly status: 'active'
  readonly createdAt: string
  readonly updatedAt: string
  readonly versions: readonly WorkspaceRuleVersion[]
}

export type WorkspaceRulesRead =
  | { readonly state: 'read'; readonly rules: readonly WorkspaceRuleRecord[]; readonly capturedAt: string }
  | { readonly state: 'unavailable' }

export type WorkspaceRuleWriteRequest =
  | { readonly kind: 'rule-create'; readonly workspaceRef: string; readonly title: string; readonly body: string }
  | { readonly kind: 'rule-update'; readonly ruleId: string; readonly title?: string; readonly body?: string }
  | { readonly kind: 'rule-remove'; readonly ruleId: string }
  | { readonly kind: 'rule-rollback'; readonly ruleId: string; readonly version: number }

export type WorkspaceRuleWriteOutcome =
  | { readonly state: 'saved'; readonly entity: 'rule'; readonly id: string; readonly savedAt: string }
  | { readonly state: 'rejected'; readonly code: string; readonly message: string }
  | { readonly state: 'unavailable' }

/** T6-5 (W3): workspace storefront draft preview + dual-gate publish. The draft source of truth
 *  is the workspace file `storefront-draft.json`; the renderer supplies only the workspace id
 *  and the named publish act. */
export type StorefrontDraftChannel = 'shopify-draft-theme' | 'static-preview-webhook'

export type StorefrontDraftRequest =
  | { readonly action: 'preview'; readonly workspaceId: string }
  | {
    readonly action: 'publish'
    readonly workspaceId: string
    readonly humanApproved: boolean
    readonly channel?: StorefrontDraftChannel
    readonly gatewayUrl?: string
    readonly shopDomain?: string
    readonly targetThemeId?: string | number
    readonly pageHandle?: string
    readonly secretRef?: string
  }

export interface StorefrontDraftGateViolationView {
  readonly gateId: string
  readonly gateGroup: 'ad_hook_continuity' | 'p0_compliance'
  readonly categoryZh: string
  readonly field: string
  readonly offendingSegment: string
  readonly guidanceZh: string
}

export interface StorefrontDraftGateView {
  readonly status: 'PASS' | 'BLOCKED_VETO'
  readonly publishLocked: boolean
  readonly continuityPassed: boolean
  readonly compliancePassed: boolean
  readonly violations: readonly StorefrontDraftGateViolationView[]
}

export type StorefrontDraftOutcome =
  | {
    readonly state: 'preview'
    readonly workspaceId: string
    readonly skuLabel: string
    readonly marketLabel: string
    readonly priceSummary: string
    readonly buildSha256: string
    readonly srcDoc: string
    readonly gate: StorefrontDraftGateView
    readonly publishable: boolean
  }
  | {
    readonly state: 'published'
    readonly workspaceId: string
    readonly channel: StorefrontDraftChannel
    readonly previewUrl: string
    readonly buildSha256: string
    readonly auditEventId: string
    readonly gate: StorefrontDraftGateView
  }
  | {
    readonly state: 'refused'
    readonly code: string
    readonly gate?: StorefrontDraftGateView
    readonly observedRole?: string
    readonly messageZh?: string
  }

/** Figma review domain (S023 — 任务内多专家并行审核结果卡): structured review reports plus
 *  their findings. Device-local data behind local-system admission. The caller never
 *  supplies timestamps or ids; the store stamps and mints `RPT-`/`FND-` ids. Finding
 *  status machine: pending → applied | dismissed (terminal). `finding-apply` records the
 *  user's apply decision only — the rewritten artifact revision belongs to the
 *  orchestration layer's artifact-recorded flow, which a device-local route cannot mint. */
export interface ReviewFindingOccurrenceRef {
  readonly filePath: string
  readonly revisionId: string
  readonly startLine: number
  readonly endLine: number
  readonly exactQuote: string
}

export interface ReviewFindingDraft {
  readonly category: string
  readonly severity: 'high' | 'medium' | 'low'
  readonly quote: string
  readonly suggestion: string
  readonly basis?: string | null
  readonly occurrenceRef?: ReviewFindingOccurrenceRef | null
}

export type ReviewWriteRequest =
  | {
    readonly kind: 'report-create'
    readonly matterId: string
    readonly artifactId?: string | null
    readonly baselinePackageRevisionId?: string | null
    readonly verdict: string
    readonly expertIds: readonly string[]
    readonly findings?: readonly ReviewFindingDraft[]
  }
  | { readonly kind: 'finding-create'; readonly reportId: string } & ReviewFindingDraft
  | {
    readonly kind: 'finding-update'
    readonly findingId: string
    readonly category?: string
    readonly severity?: 'high' | 'medium' | 'low'
    readonly quote?: string
    readonly suggestion?: string
    readonly basis?: string | null
  }
  | { readonly kind: 'finding-apply'; readonly findingId: string }
  | { readonly kind: 'finding-dismiss'; readonly findingId: string }
  /** F03 (Figma 帧 23): apply all pending findings into a synthesized revised version, or revert one. */
  | {
    readonly kind: 'report-apply-all'
    readonly reportId: string
    readonly sourceText?: string | null
    readonly baselineDocument?: { readonly filePath: string; readonly revisionId: string; readonly content: string } | null
  }
  | { readonly kind: 'finding-revert'; readonly findingId: string }

/** Figma knowledge-graph domain (S042/S029, DB-9): writes for the business entity family.
 *  Expert nodes and collaboration edges are computed at read time and have no write act. */
export type GraphEntityFactDraft = {
  readonly text: string
  readonly source?: string | null
  readonly at?: string | null
  readonly status?: 'current' | 'superseded'
}

export type GraphWriteRequest =
  | {
    readonly kind: 'entity-create'
    readonly type: 'market' | 'competitor' | 'regulation' | 'product' | 'channel' | 'matter'
    readonly title: string
    readonly summary?: string | null
    readonly status?: 'current' | 'superseded'
    readonly facts?: readonly GraphEntityFactDraft[]
  }
  | {
    readonly kind: 'entity-update'
    readonly entityId: string
    readonly title?: string
    readonly summary?: string | null
    readonly status?: 'current' | 'superseded'
    readonly facts?: readonly GraphEntityFactDraft[]
  }
  | { readonly kind: 'entity-remove'; readonly entityId: string }
  | {
    readonly kind: 'edge-create'
    readonly fromId: string
    readonly toId: string
    readonly edgeKind: 'belongs-to' | 'requires' | 'plans-enter' | 'channel' | 'references'
  }
  | { readonly kind: 'edge-remove'; readonly edgeId: string }

/** Figma inbox-channel domain (S051/S052, DB-5): channel config + wake policy.
 *  credentialsRef is a NAME into the instance-credential store — values never cross
 *  this wire. `webhook` is a reserved wake mode the local build refuses to persist. */
/** Figma F13 (帧 51/52): per-source delivery policy — how a NEW inbound message reaches the
 *  user. `realtime` notifies per message, `digest` folds one poll pass into a single notice,
 *  `silent` never notifies (the inbox ledger still records everything). This is the delivery
 *  half of the wake story; `wakePolicy` stays the polling mechanics. Absent on legacy records
 *  reads as `silent` — the pre-policy behavior was no notification at all. */
export type InboxDeliveryMode = 'realtime' | 'digest' | 'silent'

export type InboxChannelWriteRequest =
  | {
    readonly kind: 'channel-create'
    readonly type: InboxChannelType
    readonly name: string
    /** ADR-0515 D3: absent means `file` (the shipped default); `platform` selects the
     *  Feishu/WeCom adapter and then requires `chatId` at poll time. */
    readonly source?: InboxChannelSource
    /** Platform chat/container identifier — not a secret; the provider needs it to know
     *  which conversation to poll. */
    readonly chatId?: string | null
    readonly credentialsRef?: string | null
    readonly wakePolicy?: { readonly mode: 'poll' | 'webhook' | 'websocket'; readonly intervalSec: number }
    readonly deliveryMode?: InboxDeliveryMode
  }
  | {
    readonly kind: 'channel-update'
    readonly channelId: string
    readonly name?: string
    readonly source?: InboxChannelSource
    readonly chatId?: string | null
    readonly credentialsRef?: string | null
    readonly status?: 'active' | 'paused' | 'error'
    readonly wakePolicy?: { readonly mode: 'poll' | 'webhook' | 'websocket'; readonly intervalSec: number }
    readonly deliveryMode?: InboxDeliveryMode
  }
  | { readonly kind: 'channel-remove'; readonly channelId: string }
  | { readonly kind: 'channel-poll-record'; readonly channelId: string; readonly ok: boolean; readonly error?: string }
  /** S054: arm/revoke one IM principal for remote approval on a platform channel. The grant is
   *  memory-bound to this boot; `principalId` is write-only on the wire and never echoed in the
   *  channel read projection (only the boolean `remoteApprovalArmed` is). */
  | {
    readonly kind: 'remote-approver-arm'
    readonly channelId: string
    readonly principalId: string
    readonly armed: boolean
  }

/** Figma inbox-message domain (S047–S053, DB-7): the inbound ledger the poll runner
 *  appends to. `message-record` dedupes on (channelId, externalId); `message-update`
 *  uses explicit-null-clears patch semantics for the matter link and the inbox
 *  annotation fields (@ 与指派 assignee, 交接 delegatedFrom/handoverNote). */
export type InboxMessageWriteRequest =
  | {
    readonly kind: 'message-record'
    readonly channelId: string
    readonly channelType: InboxChannelType
    readonly externalId: string
    readonly senderName: string
    readonly text: string
    readonly receivedAt?: string
  }
  | { readonly kind: 'message-read'; readonly messageId: string }
  | {
    readonly kind: 'message-update'
    readonly messageId: string
    readonly matterRef?: string | null
    readonly assignee?: string | null
    readonly delegatedFrom?: string | null
    readonly handoverNote?: string | null
    readonly linkedDraftId?: string | null
  }
  | { readonly kind: 'message-remove'; readonly messageId: string }
  | { readonly kind: 'message-reply'; readonly messageId: string; readonly text: string; readonly confirmed: true }

/** Figma billing domain (S064/S066, DB-3, Q-L1): local-estimate records. `billing-generate`
 *  recomputes a YYYY-MM period from the device-local usage ledgers; `price-book-update`
 *  edits unit prices only — the unit set is closed (each unit names one real ledger). */
export type BillingWriteRequest =
  | { readonly kind: 'billing-generate'; readonly period?: string }
  | {
    readonly kind: 'price-book-update'
    readonly units: readonly { readonly unit: 'flow-run' | 'review-report' | 'outcome-evaluation' | 'playbook-run', readonly unitPrice: number }[]
  }
/** Figma review domain (S023): the wire record shapes the state slot carries. They mirror
 *  `main/matter/review-store.ts` records; main owns persistence, the view only reads them. */
export interface ReviewReportView {
  readonly reportId: string
  readonly matterId: string
  readonly artifactId: string | null
  readonly verdict: string
  readonly expertIds: readonly string[]
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ReviewFindingView {
  readonly findingId: string
  readonly reportId: string
  readonly category: string
  readonly severity: 'high' | 'medium' | 'low'
  readonly quote: string
  readonly suggestion: string
  readonly basis: string | null
  readonly status: 'pending' | 'applied' | 'dismissed'
  readonly appliedAt: string | null
  readonly dismissedAt: string | null
  readonly createdAt: string
  readonly updatedAt: string
}

/** The review projection riding `/.sage/state`: reports + findings in one snapshot, or the
 *  named store unavailable. Writes stay on `POST /.sage/reviews`. */
export type ReviewStatus =
  | { readonly state: 'read'; readonly capturedAt: string; readonly reports: readonly ReviewReportView[]; readonly findings: readonly ReviewFindingView[] }
  | { readonly state: 'unavailable'; readonly code: string; readonly reports: readonly ReviewReportView[]; readonly findings: readonly ReviewFindingView[] }

/** S002 first-run gate fact riding `/.sage/state`: only the completed flag crosses the wire —
 *  the wizard re-reads the full onboarding family through `/.sage/settings` once it shows.
 *  Optional on the state: a composition without the port emits no slot, and the renderer reads
 *  absence as "not confirmed", never as "incomplete". */
export type OnboardingGateStatus =
  | { readonly state: 'read'; readonly completed: boolean }
  | { readonly state: 'unavailable'; readonly code: string | null }

/** The receipt a committed collaboration write returns. It is a receipt, not a projection: the
 *  renderer must re-read `/.sage/state` for the new list rather than paint this as the list. */
/** The receipt reports exactly what the store committed — it never translates vocabularies.
 *
 *  Two shapes, because two facts. Project/Issue/Discussion commit a *status*; a work item commits
 *  a *kind* and has no status at all (see `createWorkItem`). Folding kind into `status` would push
 *  「待处理 / 需要澄清 / 动态」into the status vocabulary the first two families own. */
export type CollaborationWriteReceipt =
  | {
    readonly state: 'saved'
    readonly entity: 'project' | 'issue' | 'discussion'
    /** Project/Issue use the four work states; a discussion uses open/waiting/resolved. */
    readonly status: 'backlog' | 'active' | 'review' | 'done' | 'open' | 'waiting' | 'resolved'
    readonly id: string
    readonly savedAt: string
  }
  | {
    readonly state: 'saved'
    readonly entity: 'work-item'
    readonly workItemKind: 'needs' | 'clarification' | 'updates'
    readonly id: string
    readonly savedAt: string
  }

export type KnowledgeBaseKind = 'local' | 'mcp'

export interface McpKnowledgeBinding {
  readonly mcpServerName: string
  readonly usageProtocol: string
  readonly unavailableFallbackText: string
  readonly recommendedPresetRef?: string
  readonly connectorRemoved?: boolean
  /** T-W2-03: orthogonal ownership and controlled external range (UI-05 / UI-06). */
  readonly ownershipScope?: import('../domain/evo-contracts.js').KnowledgeOwnershipScope
  readonly sourceRange?: import('../domain/evo-contracts.js').ExternalSourceRange
  readonly connectorRemovedReason?: string
  readonly connectorRemovedAt?: string
}

export interface ExpertKnowledgeBindingRecord {
  readonly expertId: string
  readonly baseId: string
  readonly role: 'primary' | 'secondary'
  readonly enabled: boolean
  readonly origin: 'recommended' | 'user'
  readonly updatedAt: string
}

export interface ResolvedExpertKnowledgeBinding {
  readonly expertId: string
  readonly baseId: string | null
  readonly serverName: string | null
  readonly displayName: string
  readonly role: 'primary' | 'secondary'
  readonly enabled: boolean
  readonly origin: 'recommended' | 'user'
  readonly configured: boolean
  readonly rationale?: string
}

export interface KnowledgeBaseSummary {
  readonly baseId: string
  readonly name: string
  readonly kind?: KnowledgeBaseKind
  readonly scope: 'user' | 'workspace'
  readonly workspaceRefs: readonly string[]
  readonly documentCount: number
  readonly updatedAt: string
  /** The base's own directory under $SAGE_ROOT/knowledge/bases; derived by the store, never stored. */
  readonly path: string
  readonly citationEnabled?: boolean
  readonly ownershipScope?: import('../domain/evo-contracts.js').KnowledgeOwnershipScope
  readonly accessPlanSource?: {
    readonly planCode: string
    readonly slug: string
    readonly version: string
  }
  readonly mcpBinding?: McpKnowledgeBinding
}

export type RepoWikiPageKind = 'overview' | 'module-tree' | 'key-entries' | 'tech-stack'

export interface RepoWikiPageView {
  readonly id: RepoWikiPageKind
  readonly kind: RepoWikiPageKind
  readonly title: string
  readonly summary: string
  readonly body: string
}

export interface RepoWikiCardView {
  readonly modulePath: string
  readonly fileCount: number
  readonly sampleFiles: readonly string[]
  readonly summary: string
}

export interface RepoWikiProjectSummary {
  readonly workspaceId: string
  readonly title: string
  readonly status: 'ungenerated' | 'generated' | 'failed'
  readonly failureCode?: string
  readonly pageCount: number
  readonly cardCount: number
  readonly scannedFiles?: number
  readonly skippedSymlinks?: number
  readonly truncated?: boolean
  readonly updatedAt?: string
  readonly pages?: readonly RepoWikiPageView[]
  readonly cards?: readonly RepoWikiCardView[]
}

export interface RepoWikiGenerateRequest {
  readonly workspaceId: string
}

export type RepoWikiGenerateOutcome =
  | { readonly state: 'generated'; readonly project: RepoWikiProjectSummary }
  | { readonly state: 'failed'; readonly code: string; readonly project: RepoWikiProjectSummary }
  | { readonly state: 'refused'; readonly code: 'workspace-not-found' | 'workspace-path-not-adoptable' }
  | { readonly state: 'unavailable'; readonly reason: 'repo-wiki-store-unavailable' }

export type ReadoutKnowledge =
  | {
    readonly state: 'read'
    readonly bases: readonly KnowledgeBaseSummary[]
    readonly repoWiki: { readonly projects: readonly RepoWikiProjectSummary[] }
    readonly expertKnowledgeBindings?: readonly ResolvedExpertKnowledgeBinding[]
  }
  | { readonly state: 'unavailable'; readonly reason: 'knowledge-store-unavailable' }

/** R8: one notebook entry as the detail read serves it. `sourceRef` is null when the entry was
 *  written without one — never an empty string standing in for "no source". */
export interface KnowledgeEntryView {
  readonly entryId: string
  readonly baseId: string
  readonly title: string
  readonly content: string
  readonly createdAt: string
  readonly sourceRef: string | null
  readonly citationEnabled?: boolean
  readonly citationCount?: number
}

/** R8: the detail half of `/.sage/knowledge/bases`. The list half still rides `/.sage/state`'s
 *  readout; this DTO answers only "open one base". A named base that is not in the index is its
 *  own reason, not the store-unavailable face — the two must never collapse. */
export type KnowledgeBaseDetail =
  | {
    readonly state: 'read'
    readonly base: KnowledgeBaseSummary
    readonly entries: readonly KnowledgeEntryView[]
  }
  | { readonly state: 'unavailable'; readonly reason: 'knowledge-store-unavailable' | 'knowledge-base-not-found' }

/** R5: the acceptance vocabulary. A decision is an explicit user act on a delivered artifact
 *  version; `returned` must carry the reason the user wrote, and nothing in this vocabulary can
 *  be derived from a turn ending. */
export type AcceptanceOutcome = 'accepted' | 'returned'

/** R5: one decision as written by the route. `lock` is only meaningful on `accepted`: it turns
 *  that acceptance into the locked artifact version, after which no further decision is taken. */
export interface AcceptanceDecisionRequest {
  readonly matterRef: string
  readonly outcome: AcceptanceOutcome
  /** Required non-empty when `outcome` is 'returned'; the route rejects a blank reason with 400. */
  readonly reason: string
  /** The artifact version the decision names; null when the decision names no version. */
  readonly artifactVersion: string | null
  readonly lock?: boolean
}

/** R5: the stored decision — the store mints the id and stamps the time, the caller never does. */
export interface AcceptanceDecision {
  readonly decisionId: string
  readonly matterRef: string
  readonly outcome: AcceptanceOutcome
  readonly reason: string
  readonly artifactVersion: string | null
  readonly decidedAt: string
}

/** R5: the locked artifact version of one matter. A lock is a fact about the matter, not a flag
 *  on a decision, so a later read can answer it without replaying the decision list. */
export interface AcceptanceLock {
  readonly matterRef: string
  readonly artifactVersion: string
  readonly lockedAt: string
}

/** R5: the read half of the acceptance family. `unavailable` names the store; it is never an
 *  empty decision list claiming "nothing was decided". */
export type AcceptanceStatus =
  | {
    readonly state: 'read'
    readonly decisions: readonly AcceptanceDecision[]
    readonly locks: readonly AcceptanceLock[]
  }
  | { readonly state: 'unavailable'; readonly reason: 'acceptance-store-unavailable' }

/** R5: the write outcome. A refusal is a named rule, not a transport error: an already locked
 *  matter refuses a second decision, and a `returned` without a reason refuses before the store. */
export type AcceptanceDecideOutcome =
  | { readonly state: 'saved'; readonly decision: AcceptanceDecision; readonly lock: AcceptanceLock | null }
  | { readonly state: 'refused'; readonly code: 'acceptance-locked' | 'acceptance-reason-required' | 'acceptance-invalid' }
  | { readonly state: 'unavailable'; readonly reason: 'acceptance-store-unavailable' }

/** S069/ADR-0466: the four notification-matrix event types. A record's `category` is set only
 *  by the main-process delivery path — route-written records carry none, so the renderer can
 *  never mint a typed notification the badge or DND rules would treat as real. */
export const NOTIFICATION_CATEGORIES = ['needsAction', 'taskDone', 'mention', 'billing'] as const
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number]

/** R10: one device-local notification. `readAt` is the user's own act; nothing derives it from a
 *  turn ending, and `createdAt` is minted by the store, never accepted from the caller. */
export interface NotificationRecord {
  readonly notificationId: string
  readonly kind: 'task' | 'service' | 'system'
  readonly title: string
  readonly body: string
  readonly readAt: string | null
  readonly createdAt: string
  readonly category?: NotificationCategory
  /** T9: the Panel linkage a main-side producer may mint — the center card renders
   *  the decision buttons for the named record. Like `category`, the route parser
   *  never accepts it: a renderer-written record can never carry an action. */
  readonly action?: { readonly kind: 'domain-ticket'; readonly ticketId: string }
}

/** R10: the three named writes share one route. `record` mints a new notification; the two read
 *  operations only move `readAt`. `category` is the delivery path's matrix type — the route
 *  parser never forwards it, so only main-side producers can tag a record. */
export type NotificationWriteRequest =
  | { readonly operation: 'mark-read'; readonly notificationId: string }
  | { readonly operation: 'mark-all-read' }
  | {
    readonly operation: 'record'; readonly kind: 'task' | 'service' | 'system'; readonly title: string; readonly body: string
    readonly category?: NotificationCategory
    readonly action?: { readonly kind: 'domain-ticket'; readonly ticketId: string }
  }

/** R10: the read half rides `/.sage/state`'s `notifications` slot. `unread` is computed from
 *  `items` at read time — it is never stored as a second counter that could drift. */
export type NotificationStatus =
  | { readonly state: 'read'; readonly items: readonly NotificationRecord[]; readonly unread: number }
  | { readonly state: 'unavailable'; readonly reason: 'notification-store-unavailable' }

/** R10: the write receipt. `record` is the created or updated notification; `mark-all-read` has
 *  no single record, so it answers the number of records it actually changed. */
export type NotificationWriteOutcome =
  | { readonly state: 'saved'; readonly record: NotificationRecord | null; readonly changed: number }
  | { readonly state: 'refused'; readonly code: 'notification-not-found' | 'notification-invalid' }
  | { readonly state: 'unavailable'; readonly reason: 'notification-store-unavailable' }

/** R11: a definition's trigger. `manual` fires only through `run-now`; `minutes` is the one real
 *  timer this batch wires. */
export type AutomationMisfirePolicy = 'skip' | 'run-once'

export type AutomationSchedule =
  | { readonly kind: 'manual' }
  | { readonly kind: 'minutes'; readonly everyMinutes: number }
  | { readonly kind: 'daily'; readonly time: string; readonly timeZone?: string }
  | { readonly kind: 'monthly'; readonly day: number; readonly time: string; readonly timeZone?: string }
  | { readonly kind: 'weekly'; readonly weekdays: readonly number[]; readonly time: string; readonly timeZone?: string }
  | { readonly kind: 'cron'; readonly expression: string; readonly timeZone?: string }

/** R11: one saved automation. `nextRunAt` is computed by the store from `schedule` and the
 *  enable/disable act — the caller never supplies it, so "scheduled" cannot be faked. */
export interface AutomationDefinition {
  readonly definitionId: string
  readonly name: string
  readonly schedule: AutomationSchedule
  readonly playbookRef: string | null
  /** T-W4-04 (E11): `playbook_ref` is the legacy default; `workflow_ref` stores only a
   *  reference, its inputs and an optional threshold. */
  readonly contentKind?: AutomationContentKind
  /** Present exactly when `contentKind` is `workflow_ref`. */
  readonly workflow?: AutomationWorkflowRef
  readonly enabled: boolean
  readonly nextRunAt: string | null
  readonly misfirePolicy?: AutomationMisfirePolicy
  readonly wakeWhenClosed?: boolean
  /** T9: the Executor binding the domain layer stamps into each Trigger's Mandate
   *  scope. Absent means the definition declares no executor — Tickets it produces
   *  answer `executor-unbound` on confirm, never a guessed workspace or expert.
   *  `matterRef` is optional: the dispatch port derives `domain:automation:<id>`
   *  so one definition's Tickets reuse one Executor session. */
  readonly executor?: {
    readonly workspaceRoot: string
    readonly expertRef: string
    readonly matterRef?: string | null
  } | null
}

export type AutomationRunOutcome = 'running' | 'succeeded' | 'failed' | 'skipped'

/** R11: one run of one definition. Every trigger writes one row — including a failure and the
 *  honest `skipped`/`executor-not-wired` boundary of this batch. */
export interface AutomationRun {
  readonly runId: string
  readonly definitionId: string
  readonly startedAt: string
  readonly endedAt: string | null
  readonly outcome: AutomationRunOutcome
  readonly reason: string | null
  /** A08: the Playbook run this firing started. Absent on rows written before the executor. */
  readonly playbookRunRef?: string | null
  /** E2E-03: marked true when the parent automation definition was deleted while preserving run history. */
  readonly definitionDeleted?: boolean
}

export type AutomationSchedulerState = 'running' | 'stopped'

/** R11: the read half. `schedulerState` is main's live timer fact, not a stored flag. */
export type AutomationStatus =
  | {
    readonly state: 'read'
    readonly definitions: readonly AutomationDefinition[]
    readonly runs: readonly AutomationRun[]
    readonly schedulerState: AutomationSchedulerState
  }
  | { readonly state: 'unavailable'; readonly reason: 'automation-store-unavailable' }

/** R11: four named writes share one route. `save` upserts; the store mints `definitionId` when
 *  absent and owns `nextRunAt` in every case. */
export type AutomationWriteRequest =
  | {
    readonly operation: 'save'
    readonly definition: {
      readonly definitionId?: string
      readonly name: string
      readonly schedule: AutomationSchedule
      readonly playbookRef: string | null
      readonly contentKind?: AutomationContentKind
      readonly workflow?: AutomationWorkflowRef
      readonly enabled: boolean
      readonly misfirePolicy?: AutomationMisfirePolicy
      readonly wakeWhenClosed?: boolean
      readonly executor?: {
        readonly workspaceRoot: string
        readonly expertRef: string
        readonly matterRef?: string | null
      } | null
    }
  }
  | { readonly operation: 'enable'; readonly definitionId: string }
  | { readonly operation: 'disable'; readonly definitionId: string }
  | { readonly operation: 'run-now'; readonly definitionId: string }
  | { readonly operation: 'delete'; readonly definitionId: string }

/** R11: the write receipt. A rule refusal is named (`automation-no-playbook` is the one that
 *  keeps an unwired definition from ever displaying as scheduled). */
export type AutomationWriteOutcome =
  | { readonly state: 'saved'; readonly definition: AutomationDefinition }
  | { readonly state: 'ran'; readonly run: AutomationRun }
  | { readonly state: 'deleted'; readonly definitionId: string }
  | {
    readonly state: 'refused'
    readonly code:
      | 'automation-not-found'
      | 'automation-no-playbook'
      | 'automation-invalid'
      | 'mgt-advisory-only-unattended-forbidden'
      | 'launch-agent-schedule-unsupported'
      | 'launch-agent-sync-failed'
      | 'access-plan-partial-blocked'
  }
  | { readonly state: 'unavailable'; readonly reason: 'automation-store-unavailable' }

/** T9 (Wave B / superagent domain): one Ticket as the Panel and the wire read it.
 *  The shape mirrors the sealed ledger record — a Ticket is a JSON document by
 *  contract, so the state slot and the decide receipt share one vocabulary. */
export interface DomainTicketRecord {
  readonly ticketId: string
  readonly threadKey: string
  readonly state: 'pending' | 'confirmed' | 'running' | 'ended'
  readonly mandate: {
    readonly policyVersion: string
    readonly scope: Record<string, unknown>
    readonly matchedRules: readonly string[]
    readonly grantedAt: string
  }
  readonly triggerKeys: readonly string[]
  readonly summary: string
  readonly instruction: string
  readonly createdAt: string
  readonly decidedAt: string | null
  readonly endedAt: string | null
  readonly endReason: 'succeeded' | 'failed' | 'rejected' | 'executor-unbound' | null
  readonly lastDispatch: { readonly at: string; readonly code: string | null } | null
}

/** T9: one armed Source instance as the Panel reports it — `armed: false` keeps
 *  the rule visible with its named reason instead of vanishing from the list.
 *  `schedule` entries are per-binding: the bridge is one poller, each declared
 *  binding is one reported rule. */
export type DomainSourceView =
  | {
    readonly kind: 'fs-watch'
    readonly watchId: string
    readonly directory: string
    readonly armed: boolean
    readonly reason: string | null
  }
  | {
    readonly kind: 'schedule'
    readonly scheduleId: string
    readonly armed: boolean
    readonly reason: string | null
  }
  | {
    readonly kind: 'webhook'
    readonly sourceId: string
    readonly armed: boolean
    readonly reason: string | null
    readonly endpointUrl?: string
  }

/** T9: the read half rides `/.sage/state`'s `domain` slot — tickets and the
 *  armed Source roster share one read so the Panel can never disagree with itself. */
export type DomainStatus =
  | {
    readonly state: 'read'
    readonly tickets: readonly DomainTicketRecord[]
    readonly sources: readonly DomainSourceView[]
  }
  | { readonly state: 'unavailable'; readonly reason: 'domain-store-unavailable' }

export type DomainSourceType = 'fs-watch' | 'schedule' | 'webhook'

export type DomainSourceSavePayload =
  | {
    readonly sourceType: 'fs-watch'
    readonly id: string
    readonly name?: string | null
    readonly directory: string
    readonly instruction: string
    readonly workspaceId?: string | null
    readonly expertRef?: string | null
    readonly matterRef?: string | null
    readonly enabled?: boolean
    readonly autoDispatch?: boolean
  }
  | {
    readonly sourceType: 'schedule'
    readonly id: string
    readonly workspaceId?: string | null
    readonly expertRef?: string | null
    readonly matterRef?: string | null
    readonly enabled?: boolean
    readonly autoDispatch?: boolean
  }
  | {
    readonly sourceType: 'webhook'
    readonly id: string
    readonly kind?: 'github'
    readonly secret: string
    readonly prompt?: string | null
    readonly workspaceId?: string | null
    readonly expertRef?: string | null
    readonly matterRef?: string | null
    readonly enabled?: boolean
    readonly autoDispatch?: boolean
  }

/** T9 + E2E-12: the domain writes — human Ticket decision (`decide`, optional `operation` for compat) and local Source CRUD (`source-save`/`toggle`/`remove`). */
export type DomainSourceWriteRequest =
  | ({ readonly operation: 'source-save' } & DomainSourceSavePayload)
  | { readonly operation: 'source-toggle'; readonly sourceType: DomainSourceType; readonly id: string; readonly enabled: boolean }
  | { readonly operation: 'source-remove'; readonly sourceType: DomainSourceType; readonly id: string }

export type DomainTicketWriteRequest =
  | { readonly operation?: 'decide'; readonly ticketId: string; readonly action: 'confirm' | 'reject' }
  | DomainSourceWriteRequest

export type DomainTicketWriteOutcome =
  | { readonly state: 'saved'; readonly ticket: DomainTicketRecord }
  | { readonly state: 'sources-saved'; readonly sources: readonly DomainSourceView[] }
  | { readonly state: 'refused'; readonly code: 'ticket-not-found' | 'ticket-not-pending' | 'source-not-found' | 'source-invalid' | 'workspace-path-not-adoptable' }
  | { readonly state: 'unavailable'; readonly reason: 'domain-store-unavailable' }

/** R12: one diagnostic check. `state` is three-valued on purpose: `unknown` means the fact was
 *  never observed, so an absent version can never render as a pass. */
export interface DiagnosticCheck {
  readonly checkId: string
  readonly label: string
  readonly state: 'pass' | 'fail' | 'unknown'
  readonly detail: string | null
}

/** R12: the one exportable bundle — versions, the platform and check names with their tri-state.
 *  It carries no credential, token, log line, session text or unscrubbed machine path. */
export interface DiagnosticBundle {
  readonly generatedAt: string
  readonly appVersion: string
  readonly platform: string
  readonly checks: readonly DiagnosticCheck[]
}

export type DiagnosticsOpenCrashDumpsOutcome =
  | { readonly state: 'opened' }
  | { readonly state: 'refused'; readonly code: string }

/** CUX-15 (B5): cross-matter attention aggregation (`GET /.sage/attention`, local-system). */
export type AttentionKind = 'approval' | 'clarification' | 'failed'

export interface AttentionItemView {
  readonly kind: AttentionKind
  readonly matterRef: string
  readonly matterTitle: string
  readonly requestId: string | null
  readonly label: string
  readonly updatedAt: string
}

export interface AttentionSummaryView {
  readonly state: 'read'
  readonly total: number
  readonly counts: {
    readonly approval: number
    readonly clarification: number
    readonly failed: number
  }
  readonly items: readonly AttentionItemView[]
  readonly updatedAt: string
}

/** R13: one version of one artifact as main observed it. `size` is null when the observation read
 *  no byte count; zero would be a claim nobody made. */
export interface ArtifactVersionRecord {
  readonly artifactId: string
  readonly version: string
  readonly savedAt: string
  readonly size: number | null
}

/** R13: the version list. `unavailable` names its reason; it never renders as "no versions". */
export type ArtifactVersionList =
  | { readonly state: 'read'; readonly versions: readonly ArtifactVersionRecord[] }
  | { readonly state: 'unavailable'; readonly reason: 'artifact-unknown' | 'artifact-versions-unavailable' }

export type ArtifactExportResult =
  | {
      readonly state: 'read'
      readonly artifactId: string
      readonly name: string
      readonly mimeType: string
      readonly encoding: 'utf8' | 'base64'
      readonly content: string
      readonly bytes: number
    }
  | {
      readonly state: 'unavailable'
      readonly reason:
        | 'artifact-unknown'
        | 'artifact-symlink-refused'
        | 'artifact-too-large'
        | 'artifact-content-unavailable'
        | 'artifact-versions-unavailable'
    }

export type ArtifactAllListResult =
  | { readonly state: 'read'; readonly cards: readonly (ArtifactCard & { readonly matterRef: string })[] }
  | { readonly state: 'unavailable'; readonly reason: 'artifact-versions-unavailable' }

/** R13: one diff hunk. */
export interface ArtifactDiffHunk {
  readonly kind: 'added' | 'removed' | 'unchanged'
  readonly text: string
}

/** R13: the two-version diff. `note` states why an empty hunk list is empty instead of letting
 *  the surface read "no changes" out of "nothing comparable was retained". */
export type ArtifactDiff =
  | {
    readonly state: 'read'
    readonly artifactId: string
    readonly fromVersion: string
    readonly toVersion: string
    readonly hunks: readonly ArtifactDiffHunk[]
    readonly note: string | null
  }
  | {
    readonly state: 'unavailable'
    readonly reason: 'artifact-unknown' | 'artifact-version-unknown' | 'artifact-versions-unavailable'
  }

export type { McpToolClass }
export type ApprovalGrantToolClassScope = McpToolClass | 'all'

/** B03 / MKB-07: one grant scope carried by an approval answer. `scope` names what the grant reaches —
 *  `matter` (this task), `workspace` (its trusted default workspace root), `connector` (the
 *  `mcp__<id>__*` connector), `file` (kept in the vocabulary; the relay wait carries no file
 *  reference, so no path registers or auto-answers on it). `allowedOnce` mirrors the one-shot
 *  decision, and `expiresAt` is null when it has no deadline. `ref` is verified main-side
 *  against the matter's own facts before a grant registers — a mismatched ref grants nothing.
 *  `toolClass` optionally narrows a `connector` grant (`'readonly' | 'feedback' | 'write' | 'all'`). */
export interface ApprovalGrantScope {
  readonly scope: 'matter' | 'workspace' | 'file' | 'connector'
  readonly ref: string
  readonly allowedOnce: boolean
  readonly expiresAt: string | null
  readonly toolClass?: ApprovalGrantToolClassScope
}

/** Ticket 041 / R14 / B03: the one approval answer request. `grantScopes` travels whole or
 *  not at all; accepted answers register the verifiable scopes into the device-local grant
 *  ledger, which then auto-answers covered waits. `capabilityLease` asks the accepted answer
 *  to also issue the 30m 4-tuple capability lease for the exact tool/workspace. */
export interface ApprovalAnswerRequest {
  readonly matterRef: string
  readonly requestId: string
  readonly outcome: 'allowed-once' | 'rejected'
  readonly grantScopes?: readonly ApprovalGrantScope[]
  readonly capabilityLease?: boolean
}

/** QDR.P07: the collaboration readout — the list half of the write route.
 *
 *  Same honesty rule as the knowledge readout: an absent index is `read` with zero rows, while a
 *  malformed, unreadable or symlinked index is the named `unavailable`. A caller must never be
 *  able to read "no store" as "no projects". */
export type ReadoutCollaboration =
  | {
    readonly state: 'read'
    readonly projects: readonly ProjectRecord[]
    readonly issues: readonly IssueRecord[]
    readonly discussions: readonly DiscussionRecord[]
    readonly workItems: readonly WorkItemRecord[]
  }
  | { readonly state: 'unavailable'; readonly reason: 'collaboration-store-unavailable' }

/** R7: where a fork draft came from. One message (session + turn) is the whole source reference;
 *  the draft keeps it so the conversion card and the created matter can name the origin. */
export interface ForkSource {
  readonly sessionId: string
  readonly turn: number
}

/** Ticket 002 (US-007/009/010): one draft as the surface sees it. `complete` is computed here so
 *  the confirm entry has exactly one source of truth. */
export interface DraftView {
  readonly draftId: string
  readonly fields: { readonly goal: string, readonly deliverable: string, readonly responsibility: string }
  readonly clarification: string
  readonly history: readonly { readonly entryId: string, readonly text: string, readonly selected: boolean }[]
  readonly status: 'editing' | 'converted'
  /** Set only from a custody receipt (ADR-0201); never a locally minted id. */
  readonly matterRef: string | null
  /** R7: the message this draft was forked from; null for an ordinary draft. */
  readonly forkSource: ForkSource | null
  /** Ticket 003: the open creation attempt, when one exists (pending / unknown / failed). */
  readonly attempt: { readonly correlation: string, readonly at: string, readonly state: 'pending' | 'dispatching' | 'unknown' | 'failed' } | null
  readonly complete: boolean
  readonly createdAt: string
  readonly updatedAt: string
}

/**
 * Ticket 046 (US-209~219): one leaf settings page. `writeEntry` is deliberately always null in
 * this release: the read-only family has no write port at all, and the field exists so a future
 * enable/import/connect entry cannot appear without changing this contract (and its assertions).
 */
export interface SettingsLeaf {
  readonly leafId: string
  readonly title: string
  readonly state: 'read' | 'unavailable'
  /** Where the fact comes from: an observation, a configuration fact, or no provider. */
  readonly source: string
  readonly note: string
  readonly writeEntry: null
}

/** Ticket 020/047 (US-107/220): the eight persistable display preferences. */
export interface DisplayPreferenceValues {
  readonly theme: 'light' | 'dark' | 'system'
  readonly language: 'zh' | 'en'
  readonly density: 'follow' | 'comfortable' | 'compact'
  readonly fontStyle: 'sans' | 'serif'
  readonly contentWidth: 'standard' | 'wide'
  readonly terminalTheme: 'follow' | 'manual'
  readonly fileIcons: 'product' | 'material'
  readonly iconAppearance: 'system' | 'light' | 'dark'
  /** ADR-0440 / B7-3: the named visual style. `sage` is the pinned kit and restates nothing. */
  readonly style: 'sage' | 'sharp-electric' | 'fashion-editorial' | 'comfortable-legible' | 'minimal-focus' | 'dark'
}

/** ADR-0334: one allowlisted credential's non-secret view — presence, source and writability;
 *  the value itself never crosses this contract. */
export interface CredentialEntryView {
  readonly name: string
  readonly configured: boolean
  readonly source: 'env' | 'file' | null
  readonly writable: boolean
}

export type CredentialOutcome =
  | { readonly state: 'read', readonly entries: readonly CredentialEntryView[] }
  | { readonly state: 'saved', readonly name: string }
  | { readonly state: 'removed', readonly name: string }
  | { readonly state: 'refused', readonly code: string, readonly retryable: boolean }

/** ADR-0339: one saved custom model route (an llm-pi-ai provider profile). ADR-0343: a
 *  catalog row (`catalog: true`) is the key-only shape — api/baseURL are null and its models
 *  come from the installed catalog. */
export interface ModelRouteView {
  readonly route: string
  readonly displayName?: string
  readonly api: string | null
  readonly baseURL: string | null
  readonly catalog: boolean
  readonly apiKeyEnv?: string
  readonly modelCount: number
  readonly modelIds: readonly string[]
  readonly credential: { readonly name: string, readonly configured: boolean } | null
}

/** ADR-0343: one entry of the installed configurable-provider directory. `declared` false
 *  means the installed catalog ships this provider and a key-only profile is complete for it. */
export interface ModelProviderView {
  readonly provider: string
  readonly displayName: string
  readonly declared: boolean
  readonly error?: string
}

/** One connectivity-test record bound to the facts it ran against (ticket 018). `current`
 *  means the record's binding revision and credential presence still hold now. `builtin` is
 *  the ADR-0343 catalog verdict: the resolved models with NO probe performed. */
export interface ModelTestView {
  readonly state: 'ok' | 'auth_failed' | 'failed' | 'unknown' | 'unreachable' | 'credential-missing' | 'unsupported' | 'builtin'
  readonly latencyMs?: number
  readonly host?: string
  readonly modelIds?: readonly string[]
  readonly testedAt: string
  readonly current: boolean
}

export interface ModelConfigRouteRead extends ModelRouteView {
  readonly test: ModelTestView | null
}

export type ModelConfigOutcome =
  | { readonly state: 'read', readonly routes: readonly ModelConfigRouteRead[], readonly namespaceRevision: number | null }
  | { readonly state: 'saved', readonly route: string }
  | { readonly state: 'removed', readonly route: string }
  | { readonly state: 'tested', readonly route: string, readonly test: ModelTestView }
  | { readonly state: 'catalog', readonly catalog: ModelCatalogRead }
  | { readonly state: 'providers', readonly providers: readonly ModelProviderView[] }
  | { readonly state: 'provider-models-saved', readonly provider: string, readonly modelIds: readonly string[] }
  | { readonly state: 'default-set', readonly selection: ModelSelectionRead }
  | { readonly state: 'routing-saved', readonly rules: readonly unknown[] }
  | { readonly state: 'refused', readonly code: string, readonly retryable: boolean }

/** ADR-0340: the live model catalog (session-controller `modelCatalog`, redacted to what the
 *  selector renders) plus the current default selection. */
export interface ModelSelectionRead {
  readonly provider: string
  readonly model: string
  readonly reasoningEffort?: string
}

export interface ModelCatalogModelRead {
  readonly id: string
  readonly name?: string
  readonly reasoningEfforts?: readonly { readonly id: string, readonly name?: string }[]
}

export interface ModelCatalogRead {
  readonly default: ModelSelectionRead | null
  readonly groups: readonly { readonly id: string, readonly name: string, readonly models: readonly ModelCatalogModelRead[] }[]
  readonly failures: readonly { readonly id: string, readonly name: string, readonly message: string }[]
}

/** The one defaults literal: the store and the unavailable-first fallback both read it. */
export const DEFAULT_DISPLAY_PREFERENCE_VALUES: DisplayPreferenceValues = {
  theme: 'light',
  language: 'zh',
  density: 'follow',
  fontStyle: 'sans',
  contentWidth: 'standard',
  terminalTheme: 'follow',
  fileIcons: 'product',
  iconAppearance: 'system',
  style: 'sage',
}

/** ADR-0619: the effective density keeps the two shipped geometry values. */
export type SageEffectiveDensity = 'comfortable' | 'compact'

/** ADR-0619 D2: the single style-to-density mapping. All six keys are the shipped default until
 *  a per-style value has design evidence and its own sign-off. */
export const STYLE_DEFAULT_DENSITY: Readonly<Record<DisplayPreferenceValues['style'], SageEffectiveDensity>> = Object.freeze({
  sage: 'comfortable',
  'sharp-electric': 'comfortable',
  'fashion-editorial': 'comfortable',
  'comfortable-legible': 'comfortable',
  'minimal-focus': 'comfortable',
  dark: 'comfortable',
})

/** ADR-0619 D1: `follow` resolves through the style table; an explicit value wins. */
export function resolveEffectiveDensity(
  density: DisplayPreferenceValues['density'],
  style: DisplayPreferenceValues['style'],
): SageEffectiveDensity {
  return density === 'follow' ? STYLE_DEFAULT_DENSITY[style] : density
}

/** Ticket 020 (US-107~113): the display preferences, one authoritative device value. */
export interface PreferencesStatus {
  readonly requested: DisplayPreferenceValues
  /** null until the first confirmed save — "已保存" never stands in for this. */
  readonly savedAt: string | null
  /** The theme in effect; null when `system` was requested but main has no observation yet. */
  readonly effectiveTheme: 'light' | 'dark' | null
  readonly systemDark: boolean | null
  readonly applies: 'live' | 'restart'
}

/** Device-local display settings returned by GET /.sage/device-preferences.
 *  This is deliberately narrower than the matter state slot: main projects only the eight
 *  requested values, the confirmed persistence timestamp, and the observed effective theme. */
export interface DevicePreferencesState {
  readonly requested: DisplayPreferenceValues
  readonly savedAt: string | null
  readonly effectiveTheme: 'light' | 'dark' | null
}

export type PreferencesSaveOutcome =
  | { readonly state: 'saved', readonly preferences: PreferencesStatus }
  | { readonly state: 'refused', readonly code: string }

/** Wave general (2026-10-21): the second locally stored settings family.
 *
 *  `null` means "no local choice recorded" — the observed reference defaults were never captured
 *  in this repository, so this contract invents no value. R2 gives the family a closed write
 *  grammar (`parseGeneralSettingsPatch`) over the nine boolean rows; the general pane switches
 *  the five that have a live behaviour. */
export interface GeneralSettingsValues {
  readonly qaAutoSkip: boolean | null
  readonly promptSuggestions: boolean | null
  readonly keepReadingAnchor: boolean | null
  readonly showToolCallCount: boolean | null
  readonly expandToolCalls: boolean | null
  readonly foldReplyProcess: boolean | null
  readonly notifyPermissionRequest: boolean | null
  readonly notifyWaitingAnswer: boolean | null
  readonly showMenuBarIcon: boolean | null
}

export const GENERAL_SETTINGS_KEYS = [
  'qaAutoSkip',
  'promptSuggestions',
  'keepReadingAnchor',
  'showToolCallCount',
  'expandToolCalls',
  'foldReplyProcess',
  'notifyPermissionRequest',
  'notifyWaitingAnswer',
  'showMenuBarIcon',
] as const satisfies readonly (keyof GeneralSettingsValues)[]

export const GENERAL_SETTINGS_DEFAULTS: GeneralSettingsValues = {
  qaAutoSkip: null,
  promptSuggestions: null,
  keepReadingAnchor: null,
  showToolCallCount: null,
  expandToolCalls: null,
  foldReplyProcess: null,
  notifyPermissionRequest: null,
  notifyWaitingAnswer: null,
  showMenuBarIcon: null,
}

/** The general family's closed write grammar: nine boolean keys, nothing else. An empty object
 *  is not a save, and `null` stays a read-only state (no local choice recorded). */
export function parseGeneralSettingsPatch(value: unknown): Partial<GeneralSettingsValues> | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length === 0) return undefined
  for (const key of keys) {
    if (!(GENERAL_SETTINGS_KEYS as readonly string[]).includes(key)) return undefined
    if (typeof record[key] !== 'boolean') return undefined
  }
  return record as Partial<GeneralSettingsValues>
}

/** R6: one user-defined shortcut. `command` is the stable command label the pane already shows
 *  (e.g. 发送消息); `keys` is the key combination the user recorded. */
export interface ShortcutBinding {
  readonly command: string
  readonly keys: string
}

/** R6: the shortcuts family. `bindings` is the whole list — one command appears once, and two
 *  commands may not claim the same key combination (the conflict rule is enforced at both the
 *  wire parser and the store). */
export interface ShortcutSettingsValues {
  readonly bindings: readonly ShortcutBinding[]
}

export const SHORTCUT_SETTINGS_DEFAULTS: ShortcutSettingsValues = { bindings: [] }

const MAX_SHORTCUT_BINDINGS = 64

function isBoundedShortcutText(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.trim() !== '' && value.length <= maxLength
}

/** Read side: a malformed element drops the whole list rather than half-adopting it. */
export function readShortcutSettingsValues(value: unknown): ShortcutSettingsValues {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return SHORTCUT_SETTINGS_DEFAULTS
  const bindings = (value as Record<string, unknown>).bindings
  if (!Array.isArray(bindings) || bindings.length > MAX_SHORTCUT_BINDINGS) return SHORTCUT_SETTINGS_DEFAULTS
  const commands = new Set<string>()
  const keys = new Set<string>()
  const out: ShortcutBinding[] = []
  for (const entry of bindings) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return SHORTCUT_SETTINGS_DEFAULTS
    const record = entry as Record<string, unknown>
    if (Object.keys(record).length !== 2) return SHORTCUT_SETTINGS_DEFAULTS
    if (!isBoundedShortcutText(record.command, 120) || !isBoundedShortcutText(record.keys, 80)) return SHORTCUT_SETTINGS_DEFAULTS
    if (commands.has(record.command) || keys.has(record.keys)) return SHORTCUT_SETTINGS_DEFAULTS
    commands.add(record.command)
    keys.add(record.keys)
    out.push({ command: record.command, keys: record.keys })
  }
  return { bindings: out }
}

/** R6: the closed write grammar. The patch is the complete binding list (not a delta), so a
 *  cleared shortcut is expressible; empty lists are valid saves that clear every custom binding. */
export function parseShortcutSettingsPatch(value: unknown): Partial<ShortcutSettingsValues> | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  if (Object.keys(record).length !== 1 || !Array.isArray(record.bindings)) return undefined
  const parsed = readShortcutSettingsValues({ bindings: record.bindings })
  // `readShortcutSettingsValues` folds malformed input to the default; here a malformed list must
  // be a refusal, so compare the round trip against the input length and key shape.
  if (parsed.bindings.length !== record.bindings.length) return undefined
  return { bindings: parsed.bindings }
}

/** ADR-0446: the usage alert thresholds — "warn when the remaining share drops below this
 *  percent". `null` means "no alert set", which is not 0 ("never warn"): a threshold the user
 *  never chose must not read as a threshold they chose to disable.
 *
 *  These live in the settings document rather than the display preferences on purpose: a warning
 *  threshold decides when the product speaks up, not how a fact is drawn. `DisplayPreferenceValues`
 *  covers the latter only, and widening it would make its own contract comment false. */
export interface UsageThresholdValues {
  readonly planRemainingPercent: number | null
  readonly resourcesRemainingPercent: number | null
  /** Stitch A13: optional configurable context-window amber warning watermark (75% or 90%). */
  readonly contextWarningPercent?: 75 | 90
}

export const USAGE_THRESHOLD_KEYS = ['planRemainingPercent', 'resourcesRemainingPercent', 'contextWarningPercent'] as const

export const USAGE_THRESHOLD_DEFAULTS: UsageThresholdValues = {
  planRemainingPercent: null,
  resourcesRemainingPercent: null,
}

function isPercentOrNull(value: unknown): value is number | null {
  return value === null
    || (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100)
}

function isContextWarningPercent(value: unknown): value is 75 | 90 {
  return value === 75 || value === 90
}

/** Read side: per-key fallback to `null`, so a hand-edited percent outside 0-100 drops only
 *  itself instead of half-adopting the pair. */
export function readUsageThresholdValues(value: unknown): UsageThresholdValues {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return USAGE_THRESHOLD_DEFAULTS
  const record = value as Record<string, unknown>
  const pick = (key: 'planRemainingPercent' | 'resourcesRemainingPercent'): number | null =>
    isPercentOrNull(record[key]) ? record[key] : null
  return {
    planRemainingPercent: pick('planRemainingPercent'),
    resourcesRemainingPercent: pick('resourcesRemainingPercent'),
    ...(isContextWarningPercent(record.contextWarningPercent) ? { contextWarningPercent: record.contextWarningPercent } : {}),
  }
}

/** The closed write grammar: the allowed keys, nothing else, at least one. An out-of-range
 *  number is a refusal rather than a clamp — silently rewriting the user's 250 into 100 would hide
 *  the typo that produced it. */
export function parseUsageThresholdPatch(value: unknown): Partial<UsageThresholdValues> | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length === 0 || keys.length > USAGE_THRESHOLD_KEYS.length) return undefined
  if (!keys.every((key) => (USAGE_THRESHOLD_KEYS as readonly string[]).includes(key))) return undefined
  for (const key of keys) {
    if (key === 'contextWarningPercent') {
      if (!isContextWarningPercent(record[key])) return undefined
    } else if (!isPercentOrNull(record[key])) {
      return undefined
    }
  }
  return record as Partial<UsageThresholdValues>
}

/** NA-03 (ADR-0586 D1 / ADR-0593): local device token limits & read-only alert readout.
 *  Zero built-in default numeric limits (`null` = unset); physically isolated from cloud Credits. */
export interface LocalTokenLimitValues {
  readonly dailyTokenLimit: number | null
  readonly sessionTokenLimit: number | null
}

export const LOCAL_TOKEN_LIMIT_KEYS = ['dailyTokenLimit', 'sessionTokenLimit'] as const

export type LocalTokenLimitAlertKind = 'daily' | 'session'

export type LocalTokenLimitAlertSource = 'user-send' | 'playbook' | 'automation' | 'domain'

export interface LocalTokenLimitAlertEntry {
  readonly at: string
  readonly matterRef: string
  readonly exceededKinds: readonly LocalTokenLimitAlertKind[]
  readonly source: LocalTokenLimitAlertSource
}

export type LocalTokenLimitStatus =
  | {
    readonly state: 'read'
    readonly status: 'unset' | 'ok' | 'exceeded'
    readonly dailyTokenLimit: number | null
    readonly sessionTokenLimit: number | null
    readonly dailyTokens: number
    readonly sessionTokens: number | null
    readonly sessionScopeKey: string | null
    readonly exceededKinds: readonly LocalTokenLimitAlertKind[]
    readonly updatedAt: string | null
    readonly alerts: readonly LocalTokenLimitAlertEntry[]
  }
  | {
    readonly state: 'unavailable'
    readonly status: 'unavailable'
    readonly reason: string
    readonly dailyTokenLimit: number | null
    readonly sessionTokenLimit: number | null
    readonly dailyTokens: null
    readonly sessionTokens: null
    readonly sessionScopeKey: string | null
    readonly exceededKinds: readonly []
    readonly updatedAt: string | null
    readonly alerts: readonly LocalTokenLimitAlertEntry[]
  }

function isTokenLimitOrNull(value: unknown): value is number | null {
  return value === null
    || (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= Number.MAX_SAFE_INTEGER)
}

/** Closed write grammar for `POST /.sage/settings` `{ family: 'tokenLimits', patch }`.
 *  Only positive integers (or `null` to clear) for `dailyTokenLimit` / `sessionTokenLimit`. */
export function parseTokenLimitPatch(value: unknown): Partial<LocalTokenLimitValues> | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length === 0 || keys.length > LOCAL_TOKEN_LIMIT_KEYS.length) return undefined
  if (!keys.every((key) => (LOCAL_TOKEN_LIMIT_KEYS as readonly string[]).includes(key))) return undefined
  if (!keys.every((key) => isTokenLimitOrNull(record[key]))) return undefined
  return record as Partial<LocalTokenLimitValues>
}

/** First-run guide state (locked Figma S002): which step the wizard is on, whether it finished,
 *  and the user's market/channel/category picks. It lives in the settings document, not the
 *  display preferences, because the picks are profile data — they decide which experts and
 *  assignment examples the product recommends, not how a fact is drawn. */
export const ONBOARDING_MARKETS = ['美国', '德国', '英国', '法国', '日本', '东南亚', '中东', '其他'] as const
export const ONBOARDING_CHANNELS = ['Amazon', '独立站', 'TikTok Shop', 'Temu', '线下零售', 'B2B 批发'] as const
export const ONBOARDING_CATEGORIES = ['家用小家电', '个护美妆', '母婴', '户外运动', '家居', '3C 配件'] as const
export const ONBOARDING_CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY', 'CNY'] as const
export type OnboardingCurrency = (typeof ONBOARDING_CURRENCIES)[number]

export interface OnboardingSettingsValues {
  readonly completed: boolean
  readonly step: number
  readonly markets: readonly string[]
  readonly channels: readonly string[]
  readonly categories: readonly string[]
  /** TODO-A03: the home credential guide card's 「稍后再说」 dismissal. First-run prompt state —
   *  it lives beside the wizard facts because both answer "has the user seen this first-run
   *  surface", not because it is a wizard step or a profile pick. */
  readonly credentialPromptDismissed: boolean
  /** Stitch 2.7 (`app_74`/`app_99`): optional profile role title & settlement currency. */
  readonly roleTitle?: string
  readonly defaultCurrency?: OnboardingCurrency
}

export const ONBOARDING_KEYS = ['completed', 'step', 'markets', 'channels', 'categories', 'credentialPromptDismissed', 'roleTitle', 'defaultCurrency'] as const

export const ONBOARDING_DEFAULTS: OnboardingSettingsValues = {
  completed: false,
  step: 1,
  markets: [],
  channels: [],
  categories: [],
  credentialPromptDismissed: false,
}

function isClosedPickList(value: unknown, allowed: readonly string[]): value is readonly string[] {
  return Array.isArray(value) && value.length <= allowed.length
    && value.every((item) => typeof item === 'string' && (allowed as readonly string[]).includes(item))
}

function pickClosedList(value: unknown, allowed: readonly string[]): readonly string[] {
  if (!isClosedPickList(value, allowed)) return []
  return [...new Set(value)]
}

/** Read side: per-field fallback, so a hand-edited step or a stale option drops only itself. */
export function readOnboardingSettingsValues(value: unknown): OnboardingSettingsValues {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return ONBOARDING_DEFAULTS
  const record = value as Record<string, unknown>
  const step = record.step
  const roleTitle = typeof record.roleTitle === 'string' && record.roleTitle.trim() !== '' && record.roleTitle.length <= 60
    ? record.roleTitle.trim()
    : undefined
  const defaultCurrency = typeof record.defaultCurrency === 'string'
    && (ONBOARDING_CURRENCIES as readonly string[]).includes(record.defaultCurrency)
    ? (record.defaultCurrency as OnboardingCurrency)
    : undefined
  return {
    completed: record.completed === true,
    step: typeof step === 'number' && Number.isInteger(step) && step >= 1 && step <= 3 ? step : 1,
    markets: pickClosedList(record.markets, ONBOARDING_MARKETS),
    channels: pickClosedList(record.channels, ONBOARDING_CHANNELS),
    categories: pickClosedList(record.categories, ONBOARDING_CATEGORIES),
    credentialPromptDismissed: record.credentialPromptDismissed === true,
    ...(roleTitle === undefined ? {} : { roleTitle }),
    ...(defaultCurrency === undefined ? {} : { defaultCurrency }),
  }
}

/** The closed write grammar: the onboarding keys, at least one. Lists must already be
 *  members of the S002 option sets — the wizard sends complete selections, so a patch replaces
 *  the list wholesale rather than merging. */
export function parseOnboardingPatch(value: unknown): Partial<OnboardingSettingsValues> | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length === 0 || keys.length > ONBOARDING_KEYS.length) return undefined
  if (!keys.every((key) => (ONBOARDING_KEYS as readonly string[]).includes(key))) return undefined
  if ('completed' in record && typeof record.completed !== 'boolean') return undefined
  if ('step' in record && !(typeof record.step === 'number' && Number.isInteger(record.step) && record.step >= 1 && record.step <= 3)) return undefined
  if ('markets' in record && !isClosedPickList(record.markets, ONBOARDING_MARKETS)) return undefined
  if ('channels' in record && !isClosedPickList(record.channels, ONBOARDING_CHANNELS)) return undefined
  if ('categories' in record && !isClosedPickList(record.categories, ONBOARDING_CATEGORIES)) return undefined
  if ('credentialPromptDismissed' in record && typeof record.credentialPromptDismissed !== 'boolean') return undefined
  if ('roleTitle' in record && (typeof record.roleTitle !== 'string' || record.roleTitle.length > 60)) return undefined
  if ('defaultCurrency' in record && (typeof record.defaultCurrency !== 'string' || !(ONBOARDING_CURRENCIES as readonly string[]).includes(record.defaultCurrency))) return undefined
  return record as Partial<OnboardingSettingsValues>
}

/** S069 notification preferences. The notification center keeps every message; these keys only
 *  control the extra reminders Figma lays out — a 4×3 type×channel matrix, the do-not-disturb
 *  window and the needs-action dock badge. `email`/`push` columns persist as preferences even
 *  though no delivery adapter is wired yet; the pane says so instead of implying delivery. */
export interface NotificationSettingsValues {
  readonly needsActionInApp: boolean
  readonly needsActionPush: boolean
  readonly needsActionEmail: boolean
  readonly taskDoneInApp: boolean
  readonly taskDonePush: boolean
  readonly taskDoneEmail: boolean
  readonly mentionInApp: boolean
  readonly mentionPush: boolean
  readonly mentionEmail: boolean
  readonly billingInApp: boolean
  readonly billingPush: boolean
  readonly billingEmail: boolean
  readonly dndEnabled: boolean
  readonly dndStart: string
  readonly dndEnd: string
  readonly badgeNeedsAction: boolean
  readonly inboxWakeTier?: 'digest' | 'todo' | 'proactive'
  readonly feishuForwardAfter3m?: boolean
}

export const NOTIFICATION_MATRIX_TYPES = ['needsAction', 'taskDone', 'mention', 'billing'] as const
export const NOTIFICATION_MATRIX_CHANNELS = ['inApp', 'push', 'email'] as const
export const NOTIFICATION_KEYS = [
  'needsActionInApp', 'needsActionPush', 'needsActionEmail',
  'taskDoneInApp', 'taskDonePush', 'taskDoneEmail',
  'mentionInApp', 'mentionPush', 'mentionEmail',
  'billingInApp', 'billingPush', 'billingEmail',
  'dndEnabled', 'dndStart', 'dndEnd', 'badgeNeedsAction', 'inboxWakeTier', 'feishuForwardAfter3m',
] as const

/** Defaults: in-app reminders on (the notification center exists), push/email off (no delivery
 *  adapter is wired, so "on" would be a false promise), DND off with the Figma window, badge on. */
export const NOTIFICATION_DEFAULTS: NotificationSettingsValues = {
  needsActionInApp: true, needsActionPush: false, needsActionEmail: false,
  taskDoneInApp: true, taskDonePush: false, taskDoneEmail: false,
  mentionInApp: true, mentionPush: false, mentionEmail: false,
  billingInApp: true, billingPush: false, billingEmail: false,
  dndEnabled: false, dndStart: '22:00', dndEnd: '08:00',
  badgeNeedsAction: true,
}

function isClockTime(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
}

/** Read side: per-key fallback, so a stale or hand-edited boolean or clock string drops only
 *  itself; a malformed time falls back to the Figma window rather than half-adopting. */
export function readNotificationSettingsValues(value: unknown): NotificationSettingsValues {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return NOTIFICATION_DEFAULTS
  const record = value as Record<string, unknown>
  const pick = (key: Exclude<keyof NotificationSettingsValues, 'dndStart' | 'dndEnd' | 'inboxWakeTier' | 'feishuForwardAfter3m'>): boolean =>
    typeof record[key] === 'boolean' ? record[key] as boolean : NOTIFICATION_DEFAULTS[key]
  const wakeTier = record.inboxWakeTier === 'digest' || record.inboxWakeTier === 'todo' || record.inboxWakeTier === 'proactive'
    ? record.inboxWakeTier
    : undefined
  const feishuForwardAfter3m = typeof record.feishuForwardAfter3m === 'boolean'
    ? record.feishuForwardAfter3m
    : undefined
  return {
    needsActionInApp: pick('needsActionInApp'), needsActionPush: pick('needsActionPush'), needsActionEmail: pick('needsActionEmail'),
    taskDoneInApp: pick('taskDoneInApp'), taskDonePush: pick('taskDonePush'), taskDoneEmail: pick('taskDoneEmail'),
    mentionInApp: pick('mentionInApp'), mentionPush: pick('mentionPush'), mentionEmail: pick('mentionEmail'),
    billingInApp: pick('billingInApp'), billingPush: pick('billingPush'), billingEmail: pick('billingEmail'),
    dndEnabled: pick('dndEnabled'),
    dndStart: isClockTime(record.dndStart) ? record.dndStart : NOTIFICATION_DEFAULTS.dndStart,
    dndEnd: isClockTime(record.dndEnd) ? record.dndEnd : NOTIFICATION_DEFAULTS.dndEnd,
    badgeNeedsAction: pick('badgeNeedsAction'),
    ...(wakeTier === undefined ? {} : { inboxWakeTier: wakeTier }),
    ...(feishuForwardAfter3m === undefined ? {} : { feishuForwardAfter3m }),
  }
}

/** The closed write grammar: the sixteen notification keys, at least one, plus optional inboxWakeTier. */
export function parseNotificationPatch(value: unknown): Partial<NotificationSettingsValues> | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length === 0 || keys.length > NOTIFICATION_KEYS.length) return undefined
  if (!keys.every((key) => (NOTIFICATION_KEYS as readonly string[]).includes(key))) return undefined
  for (const key of keys) {
    if (key === 'dndStart' || key === 'dndEnd') {
      if (!isClockTime(record[key])) return undefined
    } else if (key === 'inboxWakeTier') {
      if (record[key] !== 'digest' && record[key] !== 'todo' && record[key] !== 'proactive') return undefined
    } else if (typeof record[key] !== 'boolean') return undefined
  }
  return record as Partial<NotificationSettingsValues>
}

/** Wave 2 (ADR-0636) + Track 4A (ADR-0640): Dynamic Type scale tiers mirrored onto `:root[data-sage-text-scale]`. */
export const SAGE_TEXT_SCALES = ['compact', 'standard', 'large', 'x-large'] as const
export type SageTextScale = (typeof SAGE_TEXT_SCALES)[number]

export interface AccessibilitySettingsValues {
  readonly textScale: SageTextScale
}

export const ACCESSIBILITY_SETTINGS_DEFAULTS: AccessibilitySettingsValues = {
  textScale: 'standard',
}

function isSageTextScaleValue(value: unknown): value is SageTextScale {
  return typeof value === 'string' && (SAGE_TEXT_SCALES as readonly string[]).includes(value)
}

export function readAccessibilitySettingsValues(value: unknown): AccessibilitySettingsValues {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return ACCESSIBILITY_SETTINGS_DEFAULTS
  const record = value as Record<string, unknown>
  const scale = record.textScale
  return {
    textScale: isSageTextScaleValue(scale) ? scale : 'standard',
  }
}

export function parseAccessibilityPatch(value: unknown): Partial<AccessibilitySettingsValues> | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length !== 1 || keys[0] !== 'textScale') return undefined
  const scale = record.textScale
  if (!isSageTextScaleValue(scale)) return undefined
  return { textScale: scale }
}

/** ADR-0642 (SRG-03): bounded device-local UI continuity state (`sage.settings.v1` seventh family). */
export const MODEL_ROUTING_STRATEGIES = ['balanced', 'deep', 'fast'] as const
export type ModelRoutingStrategy = (typeof MODEL_ROUTING_STRATEGIES)[number]

export const UPDATE_CHANNELS = ['stable', 'beta'] as const
export type UpdateChannel = (typeof UPDATE_CHANNELS)[number]

export const STAGE_MODEL_KEYS = ['primary', 'deepAnalysis', 'structuredData'] as const
export type StageModelKey = (typeof STAGE_MODEL_KEYS)[number]

export interface UiSessionSettingsValues {
  readonly draftsByMatter: Readonly<Record<string, string>>
  readonly commandRecents: readonly string[]
  readonly sidebarCollapsed: boolean
  readonly expandedSidebarGroups: readonly string[]
  readonly modelRoutingStrategy?: ModelRoutingStrategy
  readonly stageModelPrefs?: Readonly<Partial<Record<StageModelKey, string>>>
  readonly securityTouchIdConfirm?: boolean
  readonly securityNewDeviceAlert?: boolean
  readonly securityIdleLock15m?: boolean
  readonly updateChannel?: UpdateChannel
  readonly globalQuickLaunchShortcut?: string
  /** ADR-0709 (RT-028): owner-scoped inbox triage; only the current owner's slot is returned. */
  readonly inboxTriage?: InboxTriageSettingsValues
}

/** RT-028: inbox triage ids are stored in owner-scoped JSON; reject path traversal/control bytes. */
export interface InboxTriageSettingsValues {
  readonly ignoredIds: readonly string[]
  readonly handledIds: readonly string[]
}

export const MAX_INBOX_TRIAGE_IDS = 200
export const MAX_INBOX_TRIAGE_ID_CHARS = 128

export function isSafeInboxTriageId(value: unknown): value is string {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= MAX_INBOX_TRIAGE_ID_CHARS
    && value.trim() === value
    && !value.includes('..')
    && !/[/\\\u0000-\u001f\u007f]/u.test(value)
}

function sanitizeInboxTriageIds(raw: unknown): readonly string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (!isSafeInboxTriageId(item) || seen.has(item)) continue
    seen.add(item)
    out.push(item)
    if (out.length >= MAX_INBOX_TRIAGE_IDS) break
  }
  return out
}

/** Read side: sanitize a stored triage slot, dropping traversal ids and returning undefined on shape drift. */
export function readInboxTriageSettingsValues(raw: unknown): InboxTriageSettingsValues | undefined {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const record = raw as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length !== 2 || !keys.includes('ignoredIds') || !keys.includes('handledIds')) return undefined
  if (!Array.isArray(record.ignoredIds) || !Array.isArray(record.handledIds)) return undefined
  return {
    ignoredIds: sanitizeInboxTriageIds(record.ignoredIds),
    handledIds: sanitizeInboxTriageIds(record.handledIds),
  }
}

/** Closed write parser for `uiSession.inboxTriage`: rejects any unsafe id or shape whole. */
export function parseInboxTriageSettingsPatch(raw: unknown): InboxTriageSettingsValues | undefined {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const record = raw as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length !== 2 || !keys.includes('ignoredIds') || !keys.includes('handledIds')) return undefined
  const ignored = record.ignoredIds
  const handled = record.handledIds
  if (!Array.isArray(ignored) || !Array.isArray(handled)) return undefined
  if (ignored.length > MAX_INBOX_TRIAGE_IDS || handled.length > MAX_INBOX_TRIAGE_IDS) return undefined
  if (!ignored.every(isSafeInboxTriageId) || !handled.every(isSafeInboxTriageId)) return undefined
  return {
    ignoredIds: [...new Set(ignored)],
    handledIds: [...new Set(handled)],
  }
}

export const MAX_UI_SESSION_DRAFTS = 16
export const MAX_UI_SESSION_DRAFT_KEY_CHARS = 128
export const MAX_UI_SESSION_DRAFT_CHARS = 8_192
export const MAX_UI_SESSION_COMMAND_RECENTS = 8
export const MAX_UI_SESSION_SIDEBAR_GROUPS = 24

export const UI_SESSION_SETTINGS_DEFAULTS: UiSessionSettingsValues = {
  draftsByMatter: {},
  commandRecents: [],
  sidebarCollapsed: false,
  expandedSidebarGroups: [],
}

function sanitizeUiSessionDrafts(raw: unknown): Readonly<Record<string, string>> {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, string> = {}
  let count = 0
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= MAX_UI_SESSION_DRAFTS) break
    if (key.length > 0 && key.length <= MAX_UI_SESSION_DRAFT_KEY_CHARS && typeof val === 'string' && val.length > 0) {
      out[key] = val.length > MAX_UI_SESSION_DRAFT_CHARS ? val.slice(0, MAX_UI_SESSION_DRAFT_CHARS) : val
      count += 1
    }
  }
  return out
}

function sanitizeUiSessionIdList(raw: unknown, maxItems: number, maxChars: number): readonly string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (typeof item === 'string' && item.length > 0 && item.length <= maxChars && !seen.has(item)) {
      seen.add(item)
      out.push(item)
      if (out.length >= maxItems) break
    }
  }
  return out
}

function sanitizeStageModelPrefs(raw: unknown): Readonly<Partial<Record<StageModelKey, string>>> | undefined {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const out: Partial<Record<StageModelKey, string>> = {}
  let hasEntry = false
  for (const key of STAGE_MODEL_KEYS) {
    const val = (raw as Record<string, unknown>)[key]
    if (typeof val === 'string' && val.trim() !== '' && val.length <= 120) {
      out[key] = val.trim()
      hasEntry = true
    }
  }
  return hasEntry ? out : undefined
}

export function readUiSessionSettingsValues(value: unknown): UiSessionSettingsValues {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return UI_SESSION_SETTINGS_DEFAULTS
  const record = value as Record<string, unknown>
  const modelRoutingStrategy = typeof record.modelRoutingStrategy === 'string'
    && (MODEL_ROUTING_STRATEGIES as readonly string[]).includes(record.modelRoutingStrategy)
    ? (record.modelRoutingStrategy as ModelRoutingStrategy)
    : undefined
  const stageModelPrefs = sanitizeStageModelPrefs(record.stageModelPrefs)
  const updateChannel = typeof record.updateChannel === 'string'
    && (UPDATE_CHANNELS as readonly string[]).includes(record.updateChannel)
    ? (record.updateChannel as UpdateChannel)
    : undefined
  const globalQuickLaunchShortcut = typeof record.globalQuickLaunchShortcut === 'string'
    && record.globalQuickLaunchShortcut.trim() !== '' && record.globalQuickLaunchShortcut.length <= 40
    ? record.globalQuickLaunchShortcut.trim()
    : undefined
  const inboxTriage = readInboxTriageSettingsValues(record.inboxTriage)
  return {
    draftsByMatter: sanitizeUiSessionDrafts(record.draftsByMatter),
    commandRecents: sanitizeUiSessionIdList(record.commandRecents, MAX_UI_SESSION_COMMAND_RECENTS, 64),
    sidebarCollapsed: typeof record.sidebarCollapsed === 'boolean' ? record.sidebarCollapsed : false,
    expandedSidebarGroups: sanitizeUiSessionIdList(record.expandedSidebarGroups, MAX_UI_SESSION_SIDEBAR_GROUPS, 128),
    ...(modelRoutingStrategy === undefined ? {} : { modelRoutingStrategy }),
    ...(stageModelPrefs === undefined ? {} : { stageModelPrefs }),
    ...(typeof record.securityTouchIdConfirm === 'boolean' ? { securityTouchIdConfirm: record.securityTouchIdConfirm } : {}),
    ...(typeof record.securityNewDeviceAlert === 'boolean' ? { securityNewDeviceAlert: record.securityNewDeviceAlert } : {}),
    ...(typeof record.securityIdleLock15m === 'boolean' ? { securityIdleLock15m: record.securityIdleLock15m } : {}),
    ...(updateChannel === undefined ? {} : { updateChannel }),
    ...(globalQuickLaunchShortcut === undefined ? {} : { globalQuickLaunchShortcut }),
    ...(inboxTriage === undefined ? {} : { inboxTriage }),
  }
}

export function parseUiSessionPatch(value: unknown): Partial<UiSessionSettingsValues> | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length === 0) return undefined
  const allowed = new Set([
    'draftsByMatter',
    'commandRecents',
    'sidebarCollapsed',
    'expandedSidebarGroups',
    'modelRoutingStrategy',
    'stageModelPrefs',
    'securityTouchIdConfirm',
    'securityNewDeviceAlert',
    'securityIdleLock15m',
    'updateChannel',
    'globalQuickLaunchShortcut',
    'inboxTriage',
  ])
  if (!keys.every((key) => allowed.has(key))) return undefined
  let draftsByMatter: Readonly<Record<string, string>> | undefined
  if (Object.hasOwn(record, 'draftsByMatter')) {
    const raw = record.draftsByMatter
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined
    const entries = Object.entries(raw as Record<string, unknown>)
    if (entries.length > MAX_UI_SESSION_DRAFTS) return undefined
    const cleaned: Record<string, string> = {}
    for (const [k, v] of entries) {
      if (k.length === 0 || k.length > MAX_UI_SESSION_DRAFT_KEY_CHARS || typeof v !== 'string' || v.length > MAX_UI_SESSION_DRAFT_CHARS) {
        return undefined
      }
      if (v.length > 0) cleaned[k] = v
    }
    draftsByMatter = cleaned
  }
  let commandRecents: readonly string[] | undefined
  if (Object.hasOwn(record, 'commandRecents')) {
    if (!Array.isArray(record.commandRecents) || record.commandRecents.length > MAX_UI_SESSION_COMMAND_RECENTS) return undefined
    if (!record.commandRecents.every((item) => typeof item === 'string' && item.length > 0 && item.length <= 64)) return undefined
    commandRecents = sanitizeUiSessionIdList(record.commandRecents, MAX_UI_SESSION_COMMAND_RECENTS, 64)
  }
  let sidebarCollapsed: boolean | undefined
  if (Object.hasOwn(record, 'sidebarCollapsed')) {
    if (typeof record.sidebarCollapsed !== 'boolean') return undefined
    sidebarCollapsed = record.sidebarCollapsed
  }
  let expandedSidebarGroups: readonly string[] | undefined
  if (Object.hasOwn(record, 'expandedSidebarGroups')) {
    if (!Array.isArray(record.expandedSidebarGroups) || record.expandedSidebarGroups.length > MAX_UI_SESSION_SIDEBAR_GROUPS) return undefined
    if (!record.expandedSidebarGroups.every((item) => typeof item === 'string' && item.length > 0 && item.length <= 128)) return undefined
    expandedSidebarGroups = sanitizeUiSessionIdList(record.expandedSidebarGroups, MAX_UI_SESSION_SIDEBAR_GROUPS, 128)
  }
  let modelRoutingStrategy: ModelRoutingStrategy | undefined
  if (Object.hasOwn(record, 'modelRoutingStrategy')) {
    if (typeof record.modelRoutingStrategy !== 'string' || !(MODEL_ROUTING_STRATEGIES as readonly string[]).includes(record.modelRoutingStrategy)) {
      return undefined
    }
    modelRoutingStrategy = record.modelRoutingStrategy as ModelRoutingStrategy
  }
  let stageModelPrefs: Readonly<Partial<Record<StageModelKey, string>>> | undefined
  if (Object.hasOwn(record, 'stageModelPrefs')) {
    const rawStage = record.stageModelPrefs
    if (rawStage === null || typeof rawStage !== 'object' || Array.isArray(rawStage)) return undefined
    const stageKeys = Object.keys(rawStage as Record<string, unknown>)
    if (!stageKeys.every((k) => (STAGE_MODEL_KEYS as readonly string[]).includes(k))) return undefined
    const cleanedStage: Partial<Record<StageModelKey, string>> = {}
    for (const k of stageKeys as StageModelKey[]) {
      const v = (rawStage as Record<string, unknown>)[k]
      if (typeof v !== 'string' || v.length > 120) return undefined
      if (v.trim() !== '') cleanedStage[k] = v.trim()
    }
    stageModelPrefs = cleanedStage
  }
  let securityTouchIdConfirm: boolean | undefined
  if (Object.hasOwn(record, 'securityTouchIdConfirm')) {
    if (typeof record.securityTouchIdConfirm !== 'boolean') return undefined
    securityTouchIdConfirm = record.securityTouchIdConfirm
  }
  let securityNewDeviceAlert: boolean | undefined
  if (Object.hasOwn(record, 'securityNewDeviceAlert')) {
    if (typeof record.securityNewDeviceAlert !== 'boolean') return undefined
    securityNewDeviceAlert = record.securityNewDeviceAlert
  }
  let securityIdleLock15m: boolean | undefined
  if (Object.hasOwn(record, 'securityIdleLock15m')) {
    if (typeof record.securityIdleLock15m !== 'boolean') return undefined
    securityIdleLock15m = record.securityIdleLock15m
  }
  let updateChannel: UpdateChannel | undefined
  if (Object.hasOwn(record, 'updateChannel')) {
    if (typeof record.updateChannel !== 'string' || !(UPDATE_CHANNELS as readonly string[]).includes(record.updateChannel)) {
      return undefined
    }
    updateChannel = record.updateChannel as UpdateChannel
  }
  let globalQuickLaunchShortcut: string | undefined
  if (Object.hasOwn(record, 'globalQuickLaunchShortcut')) {
    if (typeof record.globalQuickLaunchShortcut !== 'string' || record.globalQuickLaunchShortcut.length > 40) return undefined
    globalQuickLaunchShortcut = record.globalQuickLaunchShortcut.trim()
  }
  let inboxTriage: InboxTriageSettingsValues | undefined
  if (Object.hasOwn(record, 'inboxTriage')) {
    inboxTriage = parseInboxTriageSettingsPatch(record.inboxTriage)
    if (inboxTriage === undefined) return undefined
  }
  return {
    ...(draftsByMatter === undefined ? {} : { draftsByMatter }),
    ...(commandRecents === undefined ? {} : { commandRecents }),
    ...(sidebarCollapsed === undefined ? {} : { sidebarCollapsed }),
    ...(expandedSidebarGroups === undefined ? {} : { expandedSidebarGroups }),
    ...(modelRoutingStrategy === undefined ? {} : { modelRoutingStrategy }),
    ...(stageModelPrefs === undefined ? {} : { stageModelPrefs }),
    ...(securityTouchIdConfirm === undefined ? {} : { securityTouchIdConfirm }),
    ...(securityNewDeviceAlert === undefined ? {} : { securityNewDeviceAlert }),
    ...(securityIdleLock15m === undefined ? {} : { securityIdleLock15m }),
    ...(updateChannel === undefined ? {} : { updateChannel }),
    ...(globalQuickLaunchShortcut === undefined ? {} : { globalQuickLaunchShortcut }),
    ...(inboxTriage === undefined ? {} : { inboxTriage }),
  }
}

/** The one closed write request behind `POST /.sage/settings`: a family name plus that family's
 *  own closed patch. The route boundary and the main-owned store share this type, so the wire
 *  and the file cannot drift apart. */
export type SettingsWriteRequest =
  | { readonly family: 'general', readonly patch: Partial<GeneralSettingsValues> }
  | { readonly family: 'shortcuts', readonly patch: Partial<ShortcutSettingsValues> }
  | { readonly family: 'usage', readonly patch: Partial<UsageThresholdValues> }
  | { readonly family: 'onboarding', readonly patch: Partial<OnboardingSettingsValues> }
  | { readonly family: 'notifications', readonly patch: Partial<NotificationSettingsValues> }
  | { readonly family: 'accessibility', readonly patch: Partial<AccessibilitySettingsValues> }
  | { readonly family: 'tokenLimits', readonly patch: Partial<LocalTokenLimitValues> }
  | { readonly family: 'uiSession', readonly patch: Partial<UiSessionSettingsValues> }

/** Read side: per-key fallback to `null`, so a stale or hand-edited record never half-adopts. */
export function readGeneralSettingsValues(value: unknown): GeneralSettingsValues {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return GENERAL_SETTINGS_DEFAULTS
  const record = value as Record<string, unknown>
  const pick = (key: keyof GeneralSettingsValues): boolean | null =>
    typeof record[key] === 'boolean' ? record[key] as boolean : null
  return {
    qaAutoSkip: pick('qaAutoSkip'),
    promptSuggestions: pick('promptSuggestions'),
    keepReadingAnchor: pick('keepReadingAnchor'),
    showToolCallCount: pick('showToolCallCount'),
    expandToolCalls: pick('expandToolCalls'),
    foldReplyProcess: pick('foldReplyProcess'),
    notifyPermissionRequest: pick('notifyPermissionRequest'),
    notifyWaitingAnswer: pick('notifyWaitingAnswer'),
    showMenuBarIcon: pick('showMenuBarIcon'),
  }
}

/** The read families of the settings document. Writes are per-family: each family that has a
 *  closed patch parser may be saved; a POST for any other family stays a 400 at the route. */
export const SETTINGS_FAMILIES = ['general', 'shortcuts', 'usage', 'onboarding', 'notifications', 'accessibility', 'uiSession'] as const
export type SettingsFamily = (typeof SETTINGS_FAMILIES)[number]

export interface SettingsFamilies {
  readonly general: GeneralSettingsValues
  /** R6: the user's custom shortcuts. Empty means "no custom binding", never "unread". */
  readonly shortcuts: ShortcutSettingsValues
  /** ADR-0446: the usage alert thresholds. `null` per key means "no alert set". */
  readonly usage: UsageThresholdValues
  /** S002 first-run guide: completed flag plus step and profile picks. */
  readonly onboarding: OnboardingSettingsValues
  /** S069: the notification matrix, DND window and dock badge preferences. */
  readonly notifications: NotificationSettingsValues
  /** Wave 2 (ADR-0636): Dynamic Type scale preference. */
  readonly accessibility: AccessibilitySettingsValues
  /** ADR-0642 (SRG-03): Cold-restart durable drafts, command recents, and sidebar fold state. */
  readonly uiSession: UiSessionSettingsValues
}

/** The store's snapshot and the GET DTO's values half. savedAt is null until the first save. */
export interface SettingsStatus {
  readonly families: SettingsFamilies
  readonly savedAt: string | null
}

/** P04 wave (2026-10-21): the extensions store — each category carries its own closed state,
 *  so "read: nothing installed" and "this home does not exist" can never render as the same
 *  thing. Wave 1 reads only the instance-local plugin-declaration layer; the other three
 *  categories answer `extensions-home-absent` until their own homes and writers exist. */
export interface ExtensionEntry {
  readonly id: string
  readonly displayName: string
  readonly version: string
  readonly origin: 'user' | 'local-upload'
  /** T-W7-03 (Stitch A16): declared controlled extension points (the five registered seams). */
  readonly extensionPoints?: readonly string[]
  /** Declared capability contributions; absent is "not declared", never an empty claim. */
  readonly declaredSkills?: readonly string[]
  readonly declaredConnectors?: readonly string[]
  readonly declaredTools?: readonly string[]
}

export type ExtensionsCategoryState =
  | { readonly state: 'read', readonly items: readonly ExtensionEntry[] }
  | { readonly state: 'unavailable', readonly code: string }

export interface ExtensionsEntries {
  readonly plugins: ExtensionsCategoryState
  readonly skills: ExtensionsCategoryState
  readonly connectors: ExtensionsCategoryState
  readonly agents: ExtensionsCategoryState
}

/** The main-owned extensions store snapshot: one capture instant plus the four category states. */
export interface ExtensionsStoreStatus {
  readonly capturedAt: string
  readonly entries: ExtensionsEntries
}

/** T16 (ADR-0477): one live Loader plugin entry observed through the host's mounted
 *  `ctx.pluginManager` (`dsh-plugin-manager`'s `listPlugins`). `moduleName` is the exact
 *  module specifier the Loader imported — the only field a market card may match on;
 *  `fiberPhase`/`enabled` state the observed lifecycle, never a health claim. */
export interface PluginRuntimeEntry {
  readonly entryId: string
  readonly moduleName: string
  readonly enabled: boolean
  readonly fiberPhase: string | null
  readonly patchId: string | null
  readonly readOnlyReason: string | null
}

/** The runtime inventory fold: either the trimmed listPlugins rows or a named unavailable. */
export type ExtensionsRuntimeState =
  | { readonly state: 'read', readonly entries: readonly PluginRuntimeEntry[] }
  | { readonly state: 'unavailable', readonly code: string }

/** T16 (ADR-0477): one row of the trimmed community catalog projection served to the
 *  renderer. peerStatus is main-computed against the pinned Harness peer; 'unknown' is
 *  an honest verdict for entries without a declared engines.dsh range. */
export interface PluginCatalogItem {
  readonly name: string
  readonly title: string
  readonly description: string | null
  readonly version: string | null
  readonly category: string | null
  readonly enginesDsh: string | null
  readonly peerStatus: 'ok' | 'incompatible' | 'unknown'
  readonly publishedAt: string | null
  readonly homepage: string | null
  readonly repository: string | null
}

/** The closed read value behind `/.sage/extensions/catalog`: query echo, matched total
 *  and a bounded item slice. A failing upstream answers the named unavailable instead. */
export interface PluginCatalogReadValue {
  readonly state: 'read'
  readonly capturedAt: string
  readonly query: string
  readonly total: number
  readonly items: readonly PluginCatalogItem[]
}

export interface PluginCatalogQuery {
  readonly query: string
  readonly limit: number
  /** Wave M3 (ADR-0533): optional v2 multi-source market parameters; absent keeps legacy v1 CDN read. */
  readonly v?: '2'
  readonly mode?: 'page' | 'sources'
  readonly kind?: 'plugin' | 'skill'
  readonly sourceId?: string
  readonly view?: 'discover' | 'installable'
  readonly category?: string
  readonly offset?: number
}

/** T02 local-system bootstrap: the device facts the default desktop may read before any login or
 *  matter context exists. Exact closed shape — no name, credential, session ref, configuration
 *  value, workspace or business content may enter this DTO. */
export interface LocalSystemBootstrapState {
  readonly runtime: { readonly status: 'ready' | 'unavailable' | 'recovering' }
  readonly auth: { readonly status: 'signed-in' | 'signed-out' | 'pending' }
  readonly display: { readonly theme: 'light' | 'dark' | 'system', readonly density: 'comfortable' | 'compact' }
  /** A3: the last failed auto-refresh, non-secret. Signed-out plus this notice asks for a re-login. */
  readonly identityFailure: 'identity-refresh-unavailable' | 'identity-refresh-rejected' | null
  /** ADR-0371: true only when this build runs with the local trial identity active. */
  readonly trialActive: boolean
}

/** Ticket 005 (US-012/013): one transcript entry. `echo` rows are this device's own accepted
 *  prompts; `history` rows are folded from the durable log — never from a live frame.
 *  Ticket 014: attachment-bearing messages carry the durable file references they were sent with. */
export interface SessionChannelEntry {
  readonly role: 'user' | 'assistant'
  readonly text: string
  readonly source: 'echo' | 'history'
  readonly at: string | null
  /** The durable file references of this message; empty for text-only rows. */
  readonly attachments: readonly { readonly attachmentId: string, readonly name: string, readonly bytes: number }[]
  /** Ticket 036: the message's request identity (the base's `user/message.source.rpcId`) —
   *  present only when the log actually carries it; this is what an edit references. */
  readonly messageRef?: string
}

/** W8-A: one turn's ordered part stream on the wire. `runSeq` is the `turn/start` event's own
 *  seq (the run-window boundary); parts carry the seq/turn/step the durable events stamped.
 *  `partsTruncated` says the part bound dropped middle parts — coverage is partial, never
 *  implied complete. `endKind` stays null when the log carries no `turn/end`. */
export interface SessionTurnStreamView {
  readonly runSeq: number
  readonly turn: number | null
  readonly startedAt: number | null
  readonly endedAt: number | null
  readonly endKind: string | null
  readonly endError: { readonly code: string, readonly message: string } | null
  readonly partsTruncated: boolean
  readonly parts: readonly (
    | { readonly kind: 'user', readonly requestId: string | null, readonly text: string,
        readonly files: readonly { readonly attachmentId: string, readonly name: string, readonly bytes: number }[],
        readonly seq: number }
    | { readonly kind: 'reasoning', readonly turn: number | null, readonly step: number | null,
        readonly text: string, readonly interrupted: boolean, readonly seq: number }
    | { readonly kind: 'text', readonly turn: number | null, readonly step: number | null,
        readonly text: string, readonly interrupted: boolean, readonly seq: number }
    | { readonly kind: 'tool', readonly callId: string, readonly name: string, readonly file: string | null,
        readonly turn: number | null, readonly step: number | null,
        readonly state: 'running' | 'done' | 'failed', readonly startedAt: number | null, readonly endedAt: number | null,
        readonly added: number | null, readonly removed: number | null,
        readonly hunks: readonly { readonly old: string | null, readonly new: string | null }[],
        readonly resultType: string | null, readonly resultText: string | null,
        readonly link?: { readonly url: string, readonly statusCode: number }, readonly seq: number }
  )[]
}

/** Ticket 037 (US-188): the reply's verified-action list, derived from the projection.
 *  `copy`/`quote` ride the reply text itself; `retry` appears ONLY on a determinate failure
 *  (`turn/end.reason.kind === 'error'`); an unknown outcome offers verification, never retry. */
export type SessionReplyAction = 'copy' | 'quote' | 'retry'

export interface SessionReplyView {
  readonly text: string | null
  /** The last turn's end kind, as the base's `turn/end.reason` object reports it. */
  readonly endKind: string | null
  readonly failed: boolean
  readonly actions: readonly SessionReplyAction[]
  /** ADR-0377: the failed turn's readable scalars from the durable `LlmFailure` — present only
   *  when `endKind === 'error'` and the log carried a structured error. Machine fields
   *  (`status` / `requestId`) deliberately stay in the log. */
  readonly error?: { readonly code: string, readonly message: string }
}

export interface SessionChannelStatus {
  /** `no-session` says nothing was ever sent for this matter; reading never creates one. */
  readonly state: 'read' | 'no-session' | 'unavailable'
  readonly sessionId: string | null
  /** Batch C / T11: the durable `session/title` projection when one exists (provider, fallback,
   *  or user rename); absent/null until the title service writes. */
  readonly sessionTitle?: string | null
  /** Batch C / T12: the newest `command/done` outcome (read state only). */
  readonly lastCommand?: { readonly kind: string, readonly text: string | null } | null
  /** Batch C / T12: the live agent's slash-command catalog for the composer palette. */
  readonly commands?: readonly { readonly name: string, readonly description: string, readonly hint?: string }[]
  /** Batch C / T12: the live agent's durable goal view (null = no current goal). */
  readonly goal?: {
    readonly objective: string
    readonly phase: string
    readonly roundsStarted: number | null
    readonly maxGoalRounds: number | null
    readonly activation: string | null
  } | null
  /** ADR-0493 D13 (A02): the token-meter's exact per-log counts. Null when the host sent none;
   *  an absent reading is never reported as zero. */
  readonly tokenUsage?: {
    readonly uncachedInputTokens: number
    readonly outputTokens: number
    readonly cacheReadTokens: number | null
    readonly cacheWriteTokens: number | null
  } | null
  /** A17: the session's own model selection, from the same projection payload. */
  readonly modelSelection?: { readonly provider: string, readonly model: string } | null
  /** NA-01: the active session preset from persisted session header (with send fallback). */
  readonly agentPreset?: string | null
  /** ADR-0493 D13 (A02): heuristic context composition (system / tools / messages), an estimate. */
  readonly contextBreakdown?: {
    readonly systemTokens: number
    readonly toolsTokens: number
    readonly messageTokens: number
  } | null
  /** Ticket 037: the last reply's action facts (see `SessionReplyView`). */
  readonly reply: SessionReplyView
  /** `executing` requires an open `turn/start` in the log — the ack alone never sets it. */
  readonly execution: 'idle' | 'executing'
  readonly lastTurnEnd: string | null
  /** ADR-0293: the edge key for observers — `${cursor}:${kind}` of the last turn end. The fold
   *  cursor makes two consecutive same-kind turns distinguishable; `lastTurnEnd` stays the bare
   *  kind string for UI branching. */
  readonly lastTurnEndEdge: string | null
  /** ADR-0301: the last turn's process facts from the durable fold. `durationMs` comes from the
   *  log's own millisecond timestamps when both ends carry one (null otherwise — never guessed);
   *  `iterations` counts `step/start` records of that turn; `fileWrites` are the write/edit
   *  tool runs, with BASENAMES only — a machine path never crosses this projection. */
  readonly turnProcess: {
    readonly durationMs: number | null
    /** ADR-0304: the log's own millisecond stamp of the turn end (null when absent) — the
     *  review card's update time; never a local clock. */
    readonly endedAt: number | null
    readonly iterations: number | null
    /** ADR-0378: how many `llm/retry` records the turn carried (absent on older producers).
     *  Per-turn by design — a session-lifetime total would average a healthy turn and a stalled
     *  one into the same number and erase the signal this field exists to carry. */
    readonly retries?: number
    /** ADR-0378: the log's own stamp of the newest retry in that turn (null when none). */
    readonly lastRetryAt?: number | null
    readonly fileWrites: readonly {
      readonly name: string
      readonly file: string | null
      readonly state: 'running' | 'done' | 'failed'
      readonly durationMs: number | null
      /** ADR-0302: the bounded change facts of the tool run (null when none are known). */
      readonly added: number | null
      readonly removed: number | null
      readonly hunks: readonly {
        readonly old: string | null
        readonly new: string | null
      }[]
    }[]
  }
  /** ADR-0303: the host's context-pressure projection (newest snapshot), or null when the host
   *  carries none. Reference only — never a billing or gating input. */
  readonly contextUsage: {
    readonly pressureTokens: number | null
    readonly contextWindow: number | null
    /** A07: the newest completed compaction in this read window. Absent = none was read; the
     *  read window is bounded, so absence never means "never compacted". */
    readonly compaction?: SessionCompactionView
    readonly imageOffloadCount?: number
    readonly cacheHitPercent?: number
  } | null
  readonly transcript: readonly SessionChannelEntry[]
  /** W8-A: bounded per-turn ordered part streams (newest MAX_STREAM_TURNS); empty when the
   *  stream is broken — a partial fold claims no ordering and the flat transcript degrades. */
  readonly turns: readonly SessionTurnStreamView[]
  /** true when the final text was (re)read from history — the post-break reconciliation. */
  readonly reconciled: boolean
  readonly streamBroken: boolean
  readonly code: string | null
  readonly records: number
  readonly unapplied: number
  /** Ticket 006: paused says new inputs are kept as 待继续 instead of being dispatched. */
  readonly paused: boolean
  readonly pending: readonly {
    readonly itemId: string
    readonly text: string
    readonly state: 'pending' | 'dispatching' | 'submitted' | 'consumed'
    readonly note: 'drained-at-stop' | 'consumed-by-race' | null
    readonly editable: boolean
  }[]
  /** Ticket 008 (US-028): the still-pending occurrences straight from the authoritative queue
   *  snapshot — never derived from local echoes. `position` mirrors the base's placement. */
  readonly queue: {
    /** `no-session` is a real fact (nothing was ever sent for this matter) and must not be
     *  rendered as a failed snapshot; `unavailable` means the snapshot could not be read and
     *  carries its own `reason`. */
    readonly state: 'read' | 'no-session' | 'unavailable'
    readonly occurrences: readonly {
      readonly queueItemId: string
      readonly position: 'queued' | 'steering' | 'context'
      readonly requestId: string | null
      readonly preview: string
      /** The producer's own truncation fact. Absent on older payloads: the consumer must treat
       *  absence as "integrity unknown", never as "complete". */
      readonly truncated?: boolean
    }[]
    /** Named cause for a non-read slot. Absent on older payloads. */
    readonly reason?: string | null
  }
}

export type SessionSendOutcome =
  | { readonly state: 'accepted', readonly sessionId: string, readonly requestId: string, readonly mode: 'queue' | 'steer', readonly agentPreset?: string | null }
  /** Ticket 006: paused — the text is kept as a 待继续 item and never reached the inbox. */
  | { readonly state: 'deferred', readonly itemId: string }
  | { readonly state: 'unknown', readonly code: 'session-binding-outcome-unknown' }
  /** ADR-0401 D5: a mid-turn followup whose channel answer never arrived. It owns no attempt,
   *  so there is nothing to settle durably — the no-retry rule still applies, and the named
   *  code keeps it distinguishable from the attempt-bound unknown above. */
  | { readonly state: 'unknown', readonly code: 'session-followup-outcome-unknown' }
  | { readonly state: 'refused', readonly code: string }

/** ADR-0297: one read-only look at the active matter's attempt state — the reconciliation entry
 *  for an outcome-unknown send. Every fact derives from the matter record (attempt identity,
 *  dispatch-unknown mark, closure baseline) and the session fold's turn evidence; nothing here
 *  closes, retries or rewrites anything. */
export type SessionAttemptStatus =
  | {
      readonly state: 'read'
      /** The matter the answer belongs to — the request-scoped active matter, echoed so the
       *  caller can bind the answer to the context it asked about. */
      readonly matterRef: string
      /** The currently active attempt, or null when none is active. */
      readonly active: {
        readonly attemptId: string
        /** ADR-0296 D5: the derived channel request id (the host log's `source.rpcId`). */
        readonly requestId: string
        /** ADR-0296 D4: dispatch concluded outcome-unknown for this attempt. */
        readonly dispatchUnknown: boolean
        /** Turn evidence relative to the attempt's recorded closure baseline. */
        readonly evidence: 'turn-running' | 'turn-ended' | 'awaiting-evidence'
      } | null
      /** The most recently closed attempt, so a settled unknown send can be told apart. */
      readonly last: { readonly attemptId: string, readonly status: 'succeeded' | 'failed' | 'blocked' } | null
    }
  | { readonly state: 'unavailable', readonly code: string }

/** Ticket 008 (US-027): one queue-item mutation. `queue-item-not-found` is the consumption race's
 *  honest name — the item left the queue because the base started processing it. */
export type QueueItemOutcome = { readonly state: 'ok' } | { readonly state: 'refused', readonly code: string }

/** Ticket 009 (US-097~100): one historic run as the durable log reports it. The actual model is
 *  that run's own request-header snapshot — null when the run recorded none, never today's value. */
export interface SessionHistoryRunView {
  readonly runSeq: number
  readonly turn: number | null
  readonly provider: string | null
  readonly model: string | null
  readonly endSeq: number | null
  readonly endReason: string | null
  readonly messages: number
}

export type SessionRunListOutcome =
  | { readonly state: 'read', readonly runs: readonly SessionHistoryRunView[], readonly hasMore: boolean, readonly nextBeforeSeq: number | null }
  | { readonly state: 'no-session' }
  | { readonly state: 'refused', readonly code: string }

/** Ticket 034/US-180: one clarification found in a run's durable log — the question with the
 *  answer the run actually recorded (or `answered:false` when the ask never settled). Read-only
 *  history: the surface may only look, never re-submit. */
export interface RunClarificationView {
  readonly question: string
  readonly selected: readonly string[]
  readonly custom: string | null
  readonly answered: boolean
}

/** A12: one tool call from a run's durable log, joined with its result and its durable approval
 *  pair (`approval/asked` → `approval/decided`, by the base's own ask id). Arguments are
 *  deliberately absent: write-family arguments carry full file content and no general redaction
 *  exists in main. `failureText` is the only place a denial sentence exists — the durable result
 *  carries no error code for an approval rejection. */
export interface RunToolAuditEntry {
  readonly callId: string
  readonly name: string
  /** `tool/call` event seq and wall-clock time (ms); null time when the envelope carried none. */
  readonly seq: number
  readonly at: number | null
  readonly state: 'ok' | 'failed' | 'pending'
  readonly resultAt: number | null
  /** First 400 chars of a failed result's text; null for ok/pending calls. */
  readonly failureText: string | null
  /** The asker's "why we are asking" note; never the denial reason itself. */
  readonly approvalAskedReason: string | null
  /** The durable approval outcome, `pending` when an ask was recorded without a decision, or
   *  null when no ask shared this call's id. */
  readonly approvalOutcome: 'allowed-once' | 'rejected' | 'cancelled' | 'unavailable' | 'pending' | null
  /** True when more than one durable ask shared this callId — no outcome is claimed. */
  readonly approvalAmbiguous: boolean
}

export type SessionRunDetailOutcome =
  | {
      readonly state: 'read'
      readonly runSeq: number
      readonly provider: string | null
      readonly model: string | null
      readonly endSeq: number | null
      readonly endReason: string | null
      /** ADR-0377: the failed run's readable scalars from the durable `LlmFailure` — present only
       *  when `endReason === 'error'` and the log carried a structured error. */
      readonly error?: { readonly code: string, readonly message: string }
      /** ADR-0378: the run's `llm/retry` count (absent on older producers). */
      readonly retries?: number
      readonly outputPreview: string | null
      readonly outputTruncated: boolean
      readonly userTexts: readonly string[]
      /** Ticket 034: the run's clarifications, parsed from `tool/call`/`tool/result` events. */
      readonly clarifications: readonly RunClarificationView[]
      /** A12: the run's tool calls joined with results and durable approvals, oldest first. */
      readonly toolAudit: readonly RunToolAuditEntry[]
      /** A12: how many older calls the row cap dropped — named, never silently cut. */
      readonly toolAuditDropped: number
    }
  /** US-100: an unreadable run stays missing — never a blank success. */
  | { readonly state: 'missing', readonly runSeq: number, readonly code: string }
  | { readonly state: 'no-session' }

/** Ticket 009: the last history read for the current matter (empty runs means never read — not
 *  "no runs" — so the surface must not present the empty list as a capability). */
export interface SessionHistoryStatus {
  readonly state: 'read' | 'unavailable'
  readonly runs: readonly SessionHistoryRunView[]
  readonly hasMore: boolean
  readonly nextBeforeSeq: number | null
  readonly detail: SessionRunDetailOutcome | null
  readonly at: string | null
}

/** Ticket 034 (US-177~182): the clarification card family.
 *  The pending list is exactly the live relay registry (a question exists while its waterfall
 *  blocks); `run` binds the card to the run that raised it; receipts are the submission's
 *  three-plus-one states — `aborted` exists for US-182 (stop mid-wait) and `unknown` never
 *  offers a retry, only verification. */
export interface ClarificationOptionView {
  readonly label: string
  readonly description: string | null
}

export interface ClarificationQuestionView {
  readonly questionId: string
  readonly question: string
  readonly header: string | null
  readonly detail: string | null
  readonly options: readonly ClarificationOptionView[]
  readonly multiSelect: boolean
  /** Presentation intent carried through verbatim (`plan-review` today); answers are unaffected. */
  readonly intentKind: string | null
  readonly approveLabel: string | null
}

export interface ClarificationRunRef {
  readonly runSeq: number
  readonly turn: number | null
}

export interface ClarificationCardView {
  readonly requestId: string
  readonly questions: readonly ClarificationQuestionView[]
  readonly run: ClarificationRunRef | null
  readonly raisedAt: string
}

/** US-182: a question that left the wait without an answer — `stopped` when the session was
 *  paused under it, `gone` when it simply ended. Shown as 待继续/已中止, never silently dropped. */
export interface ClarificationDeferredView extends ClarificationCardView {
  readonly reason: 'stopped' | 'gone'
}

export type ClarificationReceiptState = 'accepted' | 'effective' | 'aborted' | 'unknown'

export interface ClarificationReceiptView {
  readonly requestId: string
  readonly state: ClarificationReceiptState
  readonly submittedAt: string
  readonly code: string | null
  /** True for `aborted`/`unknown`: the surface offers verification for the same operation, never retry. */
  readonly verifyOnly: boolean
}

export interface ClarificationStatus {
  readonly state: 'read' | 'no-session' | 'unavailable'
  readonly pending: readonly ClarificationCardView[]
  readonly deferred: readonly ClarificationDeferredView[]
  readonly receipts: readonly ClarificationReceiptView[]
  readonly code: string | null
  readonly at: string | null
}

export type ClarificationAnswerOutcome =
  | { readonly state: 'recorded', readonly receipt: ClarificationReceiptView }
  | { readonly state: 'refused', readonly code: string }

/** Ticket 036 (US-185~187): one edit version of a sent message.
 *  `submission` is the version's own submission state: `unsent` until the first explicit resend,
 *  `accepted` once the base admitted that version's request identity, `effective` once the log
 *  shows the message landed, `unknown` when no ack was received (verify only — never retried and
 *  never silently placed back into the resendable queue), `not-delivered` after a verification
 *  confirmed it never landed (only then may an explicit resend happen again). */
export type SessionEditSubmission = 'unsent' | 'accepted' | 'effective' | 'unknown' | 'not-delivered'

export interface SessionEditVersionView {
  readonly version: number
  readonly text: string
  readonly savedAt: string
  readonly requestId?: string
  readonly submission: SessionEditSubmission
  readonly submittedAt: string | null
  readonly code: string | null
}

export interface SessionEditRecordView {
  readonly editId: string
  readonly messageRef: string
  /** The original message's text, captured from the channel transcript at first save and never
   *  rewritten by later versions (US-185: the original is not overwritten). */
  readonly originalText: string
  readonly activeVersion: number
  readonly versions: readonly SessionEditVersionView[]
}

export interface SessionEditsStatus {
  readonly state: 'read'
  readonly records: readonly SessionEditRecordView[]
  readonly code: string | null
  readonly at: string | null
}

/** A2-5: the matter's flagged message keys (`u:{requestId}` / `a:{turn}`), read for the
 *  active session scope. `read` means the local store answered — never a synthesized empty. */
export interface SessionMessageFlagsStatus {
  readonly state: 'read'
  readonly flags: readonly string[]
  readonly code: string | null
  readonly at: string | null
}

export type SessionMessageFlagOutcome =
  | { readonly state: 'flagged' | 'unflagged' | 'unchanged', readonly flags: readonly string[] }
  | { readonly state: 'refused', readonly code: string }

export type SessionEditSaveOutcome =
  | { readonly state: 'saved', readonly record: SessionEditRecordView }
  | { readonly state: 'refused', readonly code: string }

export type SessionEditResendOutcome =
  | { readonly state: 'recorded', readonly version: SessionEditVersionView }
  | { readonly state: 'refused', readonly code: string }

export type SessionEditVerifyOutcome =
  | { readonly state: 'checked', readonly version: SessionEditVersionView, readonly code: string | null }
  | { readonly state: 'refused', readonly code: string }

/** Ticket 038 (US-189~191): the input-area skill & plugin selectors.
 *  The lists are read-only projections of what is ACTUALLY mounted (the base's `ctx.skills`
 *  snapshot / the composed runtime inventory); a selection is a per-request reference carried
 *  with the next send — never an enablement write, never a capability claim. */
export interface InputSkillView {
  readonly name: string
  readonly displayName?: string | null
  readonly description: string | null
  readonly source: string | null
  readonly provider: string | null
  readonly userInvocable: boolean
  readonly modelInvocable: boolean
}

export interface InputPluginView {
  readonly identity: string
  readonly version: string | null
  readonly digestShort: string | null
}

export type InputSelectionKind = 'skill' | 'plugin' | 'knowledge'

export interface InputSelectedView {
  readonly kind: 'skill' | 'plugin'
  readonly ref: string
}

export interface InputSelectionsStatus {
  readonly state: 'read' | 'unavailable'
  readonly skills: readonly InputSkillView[]
  /** Set when discovery was incomplete — explicitly NOT a claim that any skill is gone. */
  readonly skillsNote: string | null
  readonly plugins: readonly InputPluginView[]
  readonly pluginsNote: string | null
  readonly selected: readonly InputSelectedView[]
  readonly selectedKnowledgeBaseIds?: readonly string[]
  readonly excludedKnowledgeBaseIds?: readonly string[]
  readonly activePresetId?: string | null
  readonly code: string | null
  readonly at: string | null
}

export type InputSelectionOutcome =
  | { readonly state: 'selected', readonly selected: readonly InputSelectedView[], readonly selectedKnowledgeBaseIds?: readonly string[], readonly excludedKnowledgeBaseIds?: readonly string[] }
  | { readonly state: 'cleared', readonly selected: readonly InputSelectedView[], readonly selectedKnowledgeBaseIds?: readonly string[], readonly excludedKnowledgeBaseIds?: readonly string[] }
  | { readonly state: 'refused', readonly code: string }

/** Ticket 039 (US-192): the plan/goal collaboration mode — the service projection's cropped view.
 *  `active` is the logged (in-force) state only; `pending` says a selection awaits the next
 *  accepted pre-step. Nothing here is ever a guess: unreadable stays `unavailable` with a code,
 *  and a matter with no session reads `no-session` (reading never creates one). */
export interface SessionPlanModeStatus {
  readonly state: 'read' | 'no-session' | 'unavailable'
  readonly reason: string | null
  /** null when not read — never a manufactured default. */
  readonly active: boolean | null
  readonly pending: boolean
}

/** Ticket 039 (US-192/193): the switch receipt. `outcome` is the base's own word
 *  (`committed | queued | cancelled | noop`); `family` is the three-state reading the UI
 *  distinguishes (applied / pending / unchanged), and `view` is the fresh post-switch read of
 *  the actual mode (null when that read failed — the receipt never invents one). A refusal is
 *  a refusal: it never fabricates a settled outcome. */
export type PlanModeSwitchReceipt =
  | {
    readonly state: 'settled'
    readonly outcome: 'committed' | 'queued' | 'cancelled' | 'noop'
    readonly family: 'applied' | 'pending' | 'unchanged'
    readonly view: { readonly active: boolean, readonly pending: boolean } | null
    readonly viewCode: string | null
    readonly at: string
  }
  | { readonly state: 'refused', readonly code: string }

/** Ticket 043 (US-203/204): the integrated terminal — READ-ONLY. The panel lists the matter's
 *  live PTY sessions (identity, type, process status; never a pid or a path) and pages the
 *  retained scrollback as a run observation. No write face exists at all: the panel's open/close
 *  is a local toggle, so a run is never cancelled by it, and terminal output can never enter the
 *  conversation history or the artifact list (structurally — this store only reads). */
export interface TerminalSessionView {
  readonly terminalId: string
  readonly name: string | null
  readonly type: string
  readonly status: { readonly kind: 'running' } | { readonly kind: 'exited', readonly exitCode: number | null, readonly signal: string | null }
}

export interface TerminalStatus {
  readonly state: 'read' | 'no-session' | 'unavailable'
  /** Named reason when unavailable — the missing-capability item, never an empty terminal. */
  readonly reason: string | null
  readonly terminals: readonly TerminalSessionView[]
}

export type TerminalReadOutcome =
  | {
    readonly state: 'read'
    readonly text: string
    readonly totalLines: number
    readonly lineBegin: number
    readonly lineEnd: number
    readonly truncated: boolean
  }
  | { readonly state: 'refused', readonly code: string }
  | { readonly state: 'unavailable', readonly code: string }

/** Ticket T3 (jobs 可视面): the background-job roster — READ-ONLY. The section lists the
 *  matter's session-visible jobs (identity, kind, lifecycle status, bounded progress detail;
 *  `owner` names the owning session or null for unowned work) and pages the retained output
 *  ring as a run observation. No write face exists at all: no start/kill/remove reaches the
 *  bridge, so a run is never cancelled by the panel and job output can never enter the
 *  conversation history or the artifact list (structurally — this store only reads). */
export interface JobView {
  readonly id: string
  readonly kind: string
  readonly label: string
  readonly owner: string | null
  readonly status: 'running' | 'stopping' | 'completed' | 'killed' | 'failed'
  readonly progress: string | null
  readonly detail: string | null
  readonly startedAt: number | null
  readonly finishedAt: number | null
  readonly outputTotal: number
}

export interface JobsStatus {
  readonly state: 'read' | 'no-session' | 'unavailable'
  /** Named reason when unavailable — the missing-capability item, never an empty roster. */
  readonly reason: string | null
  readonly jobs: readonly JobView[]
}

export type JobOutputOutcome =
  | {
    readonly state: 'read'
    readonly text: string
    readonly next: number
    readonly lossy: boolean
  }
  | { readonly state: 'refused', readonly code: string }
  | { readonly state: 'unavailable', readonly code: string }

/** Ticket T4 (dsh-schedule 挂载): the durable Host reminder catalog — every active and inactive
 *  reminder carries its ORIGINAL Session binding (`sessionId`), its committed UTC target and its
 *  last acknowledged inbox delivery. The management writes are the two the Automation skeleton
 *  offers: create (binds a new reminder to the admitted matter's session) and delete (removes a
 *  listed row). `update`/`list` stay unwired — no edit face exists on this surface. */
export interface ScheduleEntryView {
  readonly id: string
  readonly sessionId: string
  readonly kind: 'after' | 'at' | 'every' | 'daily' | 'weekly' | 'cron' | string
  readonly title: string
  readonly prompt: string | null
  readonly status: 'active' | 'inactive'
  readonly scheduledAt: string
  readonly lastDeliveryAt: string | null
}

export interface McpEditableHeaderEntry {
  readonly name: string
  readonly value?: string
  readonly credentialRef?: string
  readonly configured?: boolean
}

export type McpEditableConfig =
  | {
    readonly transport: 'stdio'
    readonly command: string
    readonly args: readonly string[]
    readonly cwd: string
    readonly envKeys: readonly string[]
    readonly additionalWritableRoots: readonly string[]
  }
  | {
    readonly transport: 'streamable-http'
    readonly url: string
    readonly headerEntries: readonly McpEditableHeaderEntry[]
  }

export interface McpAutoCreateKnowledgeBaseInput {
  readonly name: string
  readonly usageProtocol?: string
  readonly unavailableFallbackText?: string
  readonly recommendedPresetRef?: string
  readonly bindRecommendedExperts?: boolean
}

export interface McpProbeResultView {
  readonly ok: boolean
  readonly stage?: 'connect' | 'list'
  readonly message?: string
  readonly serverInfo?: { readonly name?: string; readonly version?: string }
  readonly toolNames?: readonly string[]
  readonly truncated?: boolean
  readonly durationMs: number
}

/** T6 (dsh-mcp-client 挂载) + MKB-05/06 (ADR-0588): the closed `/.sage/extensions/mcp` write union. */
export type McpRouteWriteRequest =
  | {
    readonly action: 'save'
    readonly serverName: string
    readonly transport: 'stdio' | 'streamable-http'
    readonly command?: string
    readonly args?: readonly string[]
    readonly env?: Record<string, string>
    readonly cwd?: string
    readonly url?: string
    readonly headers?: Record<string, string>
    readonly displayName?: string
    readonly additionalWritableRoots?: readonly string[]
    readonly credentialWrites?: Readonly<Record<string, string>>
    readonly allowFeedbackWithReadonly?: boolean
    readonly autoCreateKnowledgeBase?: McpAutoCreateKnowledgeBaseInput
    /** T-W2-02: labelled multi-store identity; omitted keeps the legacy defaults. */
    readonly connectorType?: string
    readonly accountId?: string
    readonly systemCategory?: ConnectorSystemCategory
    readonly permissionTier?: 'read_only' | 'draft_write'
    /** ADR-0670 T2: non-secret Logto passthrough scope declaration. */
    readonly logtoPassthrough?: {
      readonly scopes: readonly string[]
      readonly organizationId?: string
      readonly subject?: string
    }
  }
  | {
    readonly action: 'probe'
    readonly serverName: string
    readonly transport: 'stdio' | 'streamable-http'
    readonly command?: string
    readonly args?: readonly string[]
    readonly env?: Record<string, string>
    readonly cwd?: string
    readonly url?: string
    readonly headers?: Record<string, string>
    readonly displayName?: string
    readonly additionalWritableRoots?: readonly string[]
    readonly credentialWrites?: Readonly<Record<string, string>>
  }
  | { readonly action: 'delete', readonly id: string, readonly clearCredentials?: boolean }
  | { readonly action: 'restart-host', readonly force?: boolean }
  | { readonly action: 'oauth-start', readonly serverName: string, readonly url: string, readonly clientId?: string, readonly scope?: string }
  | { readonly action: 'oauth-refresh', readonly serverName: string, readonly url: string, readonly clientId?: string }
  /** T-W2-02: delete local credentials first; the remote RFC 7009 call is a separate honest axis. */
  | { readonly action: 'oauth-revoke', readonly serverName: string }
  /** MCP-HOST-02: 4-step admission smoke check (handshake, tools/list, secret echo, annotations). */
  | {
    readonly action: 'smoke-check'
    readonly connectorId?: string
    readonly productSlug: string
    readonly tier?: import('../base/mcp-universal-contract.js').ConnectorTier
    readonly transport: import('../base/mcp-universal-contract.js').UniversalTransport
    readonly url?: string
    readonly headers?: Readonly<Record<string, string>>
    readonly toolsets?: readonly string[]
    readonly waitBudgetSec?: number
    readonly command?: string
    readonly args?: readonly string[]
    readonly cwd?: string
    readonly env?: Readonly<Record<string, string>>
    readonly unannotatedToolFallback?: import('../base/mcp-universal-contract.js').UnannotatedToolFallback
  }
  | { readonly action: 'connector-export' }
  | { readonly action: 'connector-discover'; readonly baseUrl: string; readonly connectorId?: string }
  | { readonly action: 'connector-revoke'; readonly id: string }

/** T17 (ADR-0486): the closed `/.sage/extensions/install` write grammar — one third-party
 *  dependency plus its mount-row id. `peerRange` is the card's declared engines.dsh claim
 *  (re-judged main-side; absent means the resolved-manifest check is the only gate). The
 *  route parser decides SHAPE only; the install store re-validates semantics. */
export interface PluginInstallLegacyRequest {
  readonly name: string
  readonly spec: string
  readonly mountId: string
  readonly peerRange?: string | null
}

/** Wave M3 (ADR-0533): closed two-phase market install & multi-source management actions on `/.sage/extensions/install`. */
export type MarketV2InstallActionRequest =
  | { readonly action: 'preview'; readonly sourceId: string; readonly itemId: string }
  | { readonly action: 'confirm'; readonly previewId: string }
  | { readonly action: 'sources-select'; readonly kind: 'plugin' | 'skill'; readonly sourceId: string }
  | { readonly action: 'sources-add'; readonly kind: 'plugin' | 'skill'; readonly name: string; readonly url: string; readonly description?: string }
  | { readonly action: 'sources-remove'; readonly kind: 'plugin' | 'skill'; readonly sourceId: string }
  | { readonly action: 'sources-reorder'; readonly kind: 'plugin' | 'skill'; readonly sourceId: string; readonly direction: 'up' | 'down' }
  /** PM11 (ADR-0534): installed-plugin lifecycle on the same endpoint — `name` is the
   *  ledger package name; semantics (read-only set, registry gate, generation rebuild)
   *  are re-judged main-side, the route decides shape only. */
  | { readonly action: 'toggle' | 'check-update' | 'update' | 'uninstall'; readonly name: string }

export type PluginInstallRouteRequest = PluginInstallLegacyRequest | MarketV2InstallActionRequest

/** T17 (ADR-0486): one generation-install job as the wire may see it. `phase` is the
 *  whole truth: running → installed (pointer swapped, restart-required) or failed (the
 *  pipeline stage's own named code, inputs rolled back). */
export interface PluginInstallJobView {
  readonly id: string
  readonly name: string
  readonly spec: string
  readonly mountId: string
  readonly phase: 'running' | 'installed' | 'failed'
  readonly startedAt: string
  readonly finishedAt: string | null
  readonly generation: string | null
  readonly code: string | null
  readonly detail: string | null
  readonly artifactSetDigest: string | null
  readonly pairDrift: boolean | null
}

/** T17 (ADR-0486): one ledger entry folded with active-generation proof. `installed`
 *  means the dependency verifies inside the active generation's manifest; `staged`
 *  means the intent is recorded but no active generation carries it. */
export interface PluginInstallEntryView {
  readonly name: string
  readonly spec: string
  readonly mountId: string
  readonly requestedAt: string
  readonly state: 'installed' | 'staged'
  readonly mountDeclared: boolean
}

export interface ScheduleCatalogStatus {
  readonly state: 'read' | 'unavailable'
  /** Named reason when unavailable — the missing-capability item, never an empty catalog. */
  readonly reason: string | null
  readonly entries: readonly ScheduleEntryView[]
}

export type ScheduleWriteOutcome =
  | {
    readonly state: 'created'
    readonly record: {
      readonly id: string
      readonly kind: string
      readonly title: string
      readonly scheduledAt: string
    }
  }
  | { readonly state: 'deleted', readonly id: string }
  | { readonly state: 'refused' | 'unavailable', readonly code: string }

/** Ticket 048 (US-223/224): the feedback entry — the payload is exactly the user's text plus
 *  structured diagnostics (no log, no stack, no machine path, no credential is ever attached);
 *  the receipt distinguishes 已接收 from 结果未知, and an unknown is verify-only — never a resubmit. */
/** ADR-0493 D15 (A04): where a feedback submission goes. `local-only` is the shipped policy —
 *  the host telemetry chain is not wired, so no receipt may imply it left this device. */
export type FeedbackTelemetryPolicy = 'local-only'

export type FeedbackReceiptView =
  | {
      readonly state: 'accepted' | 'unknown'
      readonly requestId: string
      readonly at: string
      readonly code: string | null
      /** Absent on receipts written before A04; those must not be read as a remote hand-over. */
      readonly policy?: FeedbackTelemetryPolicy
    }
  | { readonly state: 'refused' | 'unavailable' | 'not-found', readonly requestId: string | null, readonly at: string | null, readonly code: string }

export interface FeedbackStatus {
  readonly state: 'read'
  readonly receipts: readonly FeedbackReceiptView[]
}

/** Ticket 042 (US-200~202): the model-queue verdict — folded from the base's own durable retry
 *  records (`llm/retry` = retry scheduled with its service delay + failure code; `llm/retry-started`
 *  = the wait succeeded and the next attempt starts). The three states NEVER borrow error-three-state
 *  wording: waiting/retrying/ready are service facts, and a timeout is 结果未知 (verify-only), not a
 *  failure. This store is a pure read — 排队与重试不重复提交. */
export interface ModelQueueRetryView {
  readonly retryId: string
  readonly turn: number
  readonly attempt: number
  readonly maxAttempts: number | null
  /** The SERVICE's scheduled delay (ms) — displayed as a fact, never counted down by the UI. */
  readonly delayMs: number
  readonly provider: string
  readonly failureCode: string
  /** true once `llm/retry-started` shows the wait succeeded and the attempt restarted. */
  readonly started: boolean
}

export interface ModelQueueStatus {
  readonly state: 'read' | 'no-session' | 'unavailable'
  readonly verdict: 'idle' | 'waiting' | 'retrying' | 'ready' | 'unknown'
  readonly retries: readonly ModelQueueRetryView[]
  /** true when the verdict can only offer the re-read entry (timeout/unresolved — never a retry). */
  readonly verifyOnly: boolean
  readonly reason: string | null
  readonly at: string | null
}

/** Ticket 041 (US-197~199): the external-authorization wait. A pending wait exists exactly
 *  while the base's `approval/request` waterfall is blocked on the shell's relay — the card
 *  shows the requested scope (tool) and its source note, and never reads as failed or approved.
 *  A vanished wait is 失效 and needs a fresh request; it is NEVER converted into a grant. */
/** CUX-13 (ADR-0585 §6 #9): sanitized, basename/hostname-only summary computed in main. */
export interface ApprovalSummaryView {
  readonly action: string
  readonly target: string
  readonly scope: string
}

export interface ApprovalCardView {
  readonly requestId: string
  /** The requested scope: the tool whose operation awaits the decision. */
  readonly toolName: string
  readonly callId: string | null
  /** Why the asker is asking (the request's source note); null = asker supplied none. */
  readonly reason: string | null
  /** Whether this wait can be withdrawn (the asker supplied a cancellation signal). */
  readonly withdrawable: boolean
  readonly raisedAt: string
  /** W3: the Host relay observed this turn as tainted (external open-world content); the 30m
   *  capability lease is suspended and cannot be issued for this wait. */
  readonly turnTainted?: boolean
  readonly summary?: ApprovalSummaryView
  /** T-W6-01: present when this wait is a locally minted chat business action. The dock then
   *  renders the amber 状态待核定 card instead of the tool-call approval copy. */
  readonly businessAction?: ApprovalBusinessActionView
}

export interface ApprovalBusinessActionView {
  readonly actionId: string
  readonly intent: string
  readonly label: string
}

/** CUX-14 (ADR-0585 §6 #12): post-turn follow-up suggestions read request and verdict. */
export interface SessionSuggestionsRequest {
  readonly runSeq?: number
}

export type SessionSuggestionsOutcome =
  | { readonly state: 'read', readonly items: readonly string[], readonly code: null }
  | { readonly state: 'empty', readonly items: readonly [], readonly code: null }
  | { readonly state: 'disabled' | 'skipped' | 'unavailable', readonly items: readonly [], readonly code: string }

/** A wait that left the pending list with no decision: preserved, never silently dropped. */
export interface ApprovalLapsedView extends ApprovalCardView {
  readonly lapse: 'stopped' | 'gone'
}

export type ApprovalReceiptState = 'accepted' | 'effective' | 'lapsed' | 'unknown' | 'pending_verification'

/** B03 / MKB-07: one live approval grant as the revocation surface sees it. */
export interface ApprovalGrantView {
  readonly grantId: string
  readonly scope: 'matter' | 'workspace' | 'connector'
  readonly ref: string
  readonly allowedOnce: boolean
  readonly expiresAt: string | null
  readonly createdAt: string
  readonly toolClass?: ApprovalGrantToolClassScope
}

/** B03: revoke one grant by id — device-local ledger mutation, no session dispatch. */
export interface ApprovalGrantRevokeRequest {
  readonly matterRef: string
  readonly grantId: string
}

export type ApprovalGrantRevokeOutcome =
  | { readonly state: 'recorded', readonly grantId: string }
  | { readonly state: 'refused', readonly code: string }

export interface ApprovalReceiptView {
  readonly requestId: string
  readonly state: ApprovalReceiptState
  /** The submitted decision (`allowed-once` is a one-shot grant; `withdrawn` = 撤回); null when unknown. */
  readonly outcome: 'allowed-once' | 'rejected' | 'withdrawn' | null
  readonly submittedAt: string
  readonly code: string | null
  /** true when the receipt offers verification instead of the decision buttons. */
  readonly verifyOnly: boolean
  readonly revisionId?: string | null
  /** B03: `grant` means a recorded grant auto-answered this wait — the audit distinction
   *  between the user clicking and a standing authorization covering it. `remote-im` means a
   *  verified IM principal spent a single-use remote approval code (S054). */
  readonly via?: 'user' | 'grant' | 'remote-im'
}

export interface ApprovalStatus {
  readonly state: 'read' | 'no-session' | 'unavailable'
  readonly pending: readonly ApprovalCardView[]
  readonly lapsed: readonly ApprovalLapsedView[]
  readonly receipts: readonly ApprovalReceiptView[]
  /** B03: live grants relevant to this matter (its own scope, its workspace, every connector).
   *  Absent when the grant ledger is unwired; an unavailable ledger omits the field rather
   *  than asserting "no grants". */
  readonly activeGrants?: readonly ApprovalGrantView[]
  readonly code: string | null
  readonly at: string | null
}

export type ApprovalAnswerOutcome =
  | { readonly state: 'recorded', readonly receipt: ApprovalReceiptView }
  | { readonly state: 'refused', readonly code: string }

export type ApprovalWithdrawOutcome =
  | { readonly state: 'recorded', readonly receipt: ApprovalReceiptView }
  | { readonly state: 'refused', readonly code: string }

/** Ticket 035 (US-183/184): one run's message anchor — the turn it points into, plus a short
 *  preview of that run's first user text (bounded; nothing full-length ever crosses this seam). */
export interface SessionAnchorView {
  readonly runSeq: number
  readonly turn: number | null
  readonly promptPreview: string | null
}

export type SessionAnchorListOutcome =
  | { readonly state: 'read', readonly anchors: readonly SessionAnchorView[] }
  | { readonly state: 'no-session' }
  | { readonly state: 'unavailable', readonly code: string }

/** US-184: locating a target run that cannot be read stays `missing` with its reason —
 *  the anchor rail keeps its scene instead of collapsing to a blank. */
export type SessionAnchorLocateOutcome =
  | { readonly state: 'located', readonly runSeq: number, readonly turn: number | null, readonly promptPreview: string | null }
  | { readonly state: 'missing', readonly runSeq: number, readonly code: string }
  | { readonly state: 'no-session' }

/** Ticket 035: the last anchors read + the last located target (empty anchors means never read). */
export interface SessionAnchorsStatus {
  readonly state: 'read' | 'unavailable' | 'no-session'
  readonly anchors: readonly SessionAnchorView[]
  readonly located: { readonly runSeq: number, readonly promptPreview: string | null } | null
  readonly code: string | null
  readonly at: string | null
}

/** Ticket 014 (US-071~076/083): one attachment item on its way from a picked file to a sent message.
 *  `stored` means the host's content-addressed store took the sealed bytes and the receipt's digest
 *  matched — never that a model read it; `sent` means the base accepted the prompt that carried its
 *  receipt on this session. */
export type AttachmentStage = 'candidate' | 'uploading' | 'stored' | 'sent' | 'failed' | 'source-changed' | 'cancelled'

export interface AttachmentItem {
  readonly itemId: string
  /** Display name only; the machine path never crosses this projection. */
  readonly name: string
  readonly bytes: number
  readonly stage: AttachmentStage
  /** Bytes handed to the host so far while `uploading`, else null. */
  readonly sentBytes: number | null
  /** The refusal code of a failed/source-changed item; null otherwise. */
  readonly code: string | null
}

export interface AttachmentStatus {
  readonly state: 'read' | 'unavailable'
  readonly items: readonly AttachmentItem[]
}

export type AttachmentPickOutcome =
  | { readonly state: 'picked', readonly items: readonly AttachmentItem[], readonly refused: readonly { readonly name: string, readonly code: string }[] }
  /** The dialog's own "the user cancelled" answer — a fact, not a failure. */
  | { readonly state: 'cancelled' }
  | { readonly state: 'refused', readonly code: string }

export type AttachmentUploadOutcome =
  | { readonly state: 'stored', readonly item: AttachmentItem }
  | { readonly state: 'refused', readonly code: string }

export type AttachmentControlOutcome =
  | { readonly state: 'cancelled', readonly itemId: string }
  | { readonly state: 'refused', readonly code: string }

/** BR-65: main-owned source picks. `picked` carries the main-read preview plus the
 *  opaque single-use token the matching write must echo back; `cancelled` is the
 *  dialog's own answer; `refused` names the admission/scan failure. */
export type ImportSourcePickOutcome =
  | { readonly state: 'picked', readonly fileName: string, readonly text: string, readonly token: string }
  | { readonly state: 'cancelled' }
  | { readonly state: 'refused', readonly code: string }

export type SkillSourcePickOutcome =
  | {
    readonly state: 'picked'
    readonly dirName: string
    readonly id: string | null
    readonly version: string
    readonly fileCount: number
    readonly skipped: readonly string[]
    readonly token: string
  }
  | { readonly state: 'cancelled' }
  | { readonly state: 'refused', readonly code: string }

/** Renderer-bytes adopt (composer drop/paste): `open` reserves a main-owned temp file,
 *  `chunk` appends one ordered base64 piece, `abort` discards the session. The final chunk
 *  seals the bytes into the same candidate stage `pick` produces — nothing uploads until the
 *  separate upload act. */
export type AttachmentAdoptRequest =
  | { readonly action: 'open', readonly name: string, readonly bytes: number }
  | { readonly action: 'chunk', readonly adoptId: string, readonly seq: number, readonly data: string, readonly final: boolean }
  | { readonly action: 'abort', readonly adoptId: string }

export type AttachmentAdoptOpenOutcome =
  | { readonly state: 'opened', readonly adoptId: string }
  | { readonly state: 'refused', readonly code: string }

export type AttachmentAdoptChunkOutcome =
  | { readonly state: 'chunked', readonly received: number }
  | { readonly state: 'adopted', readonly item: AttachmentItem }
  | { readonly state: 'refused', readonly code: string }

export type AttachmentAdoptAbortOutcome =
  | { readonly state: 'aborted', readonly adoptId: string }
  | { readonly state: 'refused', readonly code: string }

export type AttachmentAdoptOutcome =
  | AttachmentAdoptOpenOutcome
  | AttachmentAdoptChunkOutcome
  | AttachmentAdoptAbortOutcome

/** T7: one attachment's thumbnail bytes for the 资料 rail. `data` is canonical base64 of the
 *  sealed bytes (the same bytes `sha256` sealed at pick/adopt); `mime` is sniffed from magic
 *  bytes on the main side, never from the renderer-supplied name. The machine path stays out. */
export interface AttachmentThumbnailItem {
  readonly itemId: string
  readonly name: string
  readonly mime: string
  readonly data: string
}

export type AttachmentThumbnail =
  | { readonly state: 'read', readonly item: AttachmentThumbnailItem }
  | { readonly state: 'refused', readonly code: 'attachment-unknown' | 'attachment-not-image' | 'attachment-too-large' | 'attachment-source-changed' | 'attachment-unreadable' }

/** Ticket 015 (US-031~038/040/042): one artifact card. The record's version is what an open reads;
 *  `ready` means a fresh stat confirmed that exact version was readable — never that a generator
 *  re-ran, and never that the file is an accepted deliverable. */
export type ArtifactKind = 'text' | 'markdown' | 'code' | 'image' | 'html' | 'pdf' | 'csv' | 'office' | 'binary'

export type ArtifactCardState = 'ready' | 'absent' | 'unconfirmed'

export interface ArtifactCard {
  readonly artifactId: string
  /** Display name only; the machine path never crosses this projection. */
  readonly name: string
  readonly kind: ArtifactKind
  readonly bytes: number | null
  /** Opaque freshness token from the confirming stat. */
  readonly version: string
  readonly state: ArtifactCardState
  /** How this card came to exist: the observation feed's clue, stat-confirmed. */
  readonly source: 'changes-observed'
  readonly observedAt: string
  readonly preflight?: { readonly status: 'passed' | 'warning' | 'failed'; readonly summary: string; readonly checks?: readonly string[] }
}

export type ArtifactPreviewState =
  | { readonly state: 'closed' }
  | { readonly state: 'opening', readonly artifactId: string, readonly name: string }
  | { readonly state: 'ready', readonly artifactId: string, readonly name: string, readonly kind: ArtifactKind, readonly version: string, /** Ticket 033: panel vs full-view layout of the SAME loaded document; expanding never reloads. */ readonly expanded: boolean, /** Ticket 044: the separate window surface shows the SAME loaded version; closing it returns to the panel layout. */ readonly window: boolean, /** ADR-0476: Office renders only — the engine's declared families no installed font provides; absent means none reported (or not an Office render). */ readonly missingFonts?: readonly string[] }
  /** Failure is its own state; `retryable` re-reads the SAME version and never advances it. */
  | { readonly state: 'failed', readonly artifactId: string, readonly name: string, readonly code: string, readonly retryable: boolean }

export interface ArtifactStatus {
  readonly state: 'read' | 'unavailable'
  readonly cards: readonly ArtifactCard[]
  readonly preview: ArtifactPreviewState
}

export type ArtifactObserveOutcome =
  | { readonly state: 'observed', readonly observed: number, readonly cards: number }
  | { readonly state: 'refused', readonly code: string }

export type ArtifactOpenOutcome =
  | { readonly state: 'opened', readonly preview: ArtifactPreviewState }
  | { readonly state: 'refused', readonly code: string }

export type ArtifactCloseOutcome =
  | { readonly state: 'closed' }
  | { readonly state: 'refused', readonly code: string }

/** Ticket 033 (US-172): the full-view layout switch for the one side-preview. It only ever moves
 *  the SAME loaded document between panel and full view — no reload, no new read. */
/** Ticket 044 (US-205): the separate preview window. It opens only on an explicit action over an
 *  already-open preview and shows the SAME prepared document as the side container (zero bridge
 *  re-reads); closing it returns to the panel layout and never touches the run. */
export type ArtifactWindowOutcome =
  | { readonly state: 'opened', readonly preview: ArtifactPreviewState }
  | { readonly state: 'closed', readonly preview: ArtifactPreviewState }
  | { readonly state: 'refused', readonly code: string }

export type ArtifactFullscreenOutcome =
  | { readonly state: 'ok', readonly preview: ArtifactPreviewState }
  | { readonly state: 'refused', readonly code: string }

/** Ticket 033 (US-172, D-036): the one controlled external-link entry. Sage validates the target
 *  and hands it to the injected opener (system browser); the projection echoes scheme + host only
 *  — never the full URL with its query or credentials. */
export interface CompanionBrowserBounds {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export type CompanionBrowserRequest =
  | { readonly action: 'companion-navigate'; readonly url: string; readonly bounds?: CompanionBrowserBounds }
  | { readonly action: 'companion-bounds'; readonly bounds: CompanionBrowserBounds }
  | { readonly action: 'companion-extract' }
  | { readonly action: 'companion-capture' }
  | { readonly action: 'companion-close' }

export type ExternalLinkRouteRequest =
  | { readonly url: string }
  | CompanionBrowserRequest
  | { readonly updater: AppUpdaterActionRequest }

export type CompanionBrowserOutcome =
  | { readonly state: 'ready'; readonly url: string; readonly title: string }
  | { readonly state: 'updated' }
  | { readonly state: 'extracted'; readonly url: string; readonly title: string; readonly markdown: string; readonly excerpt: string }
  | { readonly state: 'captured'; readonly url: string; readonly title: string; readonly width: number; readonly height: number; readonly byteLength: number; readonly capturedAt: string; readonly excerpt: string }
  | { readonly state: 'closed' }
  | { readonly state: 'refused'; readonly code: string }

export type ExternalLinkOutcome =
  | { readonly state: 'opened', readonly target: { readonly scheme: 'http' | 'https', readonly host: string } }
  | { readonly state: 'refused', readonly code: string }

/** Ticket 033 (US-175/176, D-048): one typed tool result rendered by Sage-owned components.
 *  Views are the sanitized product of a strict declaration parser: sensitive fields arrive masked,
 *  unsupported types are refused by name, and no raw payload ever crosses this projection. */
export interface ToolResultTextField { readonly kind: 'text', readonly text: string }
export interface ToolResultKeyValuesField { readonly kind: 'key-values', readonly entries: readonly { readonly name: string, readonly value: string }[] }
export interface ToolResultTableField { readonly kind: 'table', readonly columns: readonly string[], readonly rows: readonly (readonly string[])[] }
export interface ToolResultLinkField { readonly kind: 'link', readonly label: string, readonly host: string, readonly url: string }
export interface ToolResultImageField { readonly kind: 'image', readonly name: string, readonly artifactId: string, readonly version: string }
/** A supported type whose exact content could not be admitted (bad scheme, unpermitted image
 *  ref): the row stays, the entry does not — and it is never replaced by substitute rendering. */
export interface ToolResultRefusedField { readonly kind: 'refused', readonly code: string }

/** UI-T14 (T-W3-01): a table / key-values declaration whose shape could not be admitted. The
 *  entry is not dropped and nothing is approximated: the sanitized structural summary rides in
 *  `techDetail`, rendered only inside a collapsed `.sage-tech-detail-flat` diagnostic area. */
export interface ToolResultFallbackField {
  readonly kind: 'fallback'
  readonly code: string
  readonly techDetail: string
}

export type ToolResultField =
  | ToolResultTextField
  | ToolResultKeyValuesField
  | ToolResultTableField
  | ToolResultLinkField
  | ToolResultImageField
  | ToolResultRefusedField
  | ToolResultFallbackField

export interface ToolResultView {
  readonly resultId: string
  readonly tool: string
  readonly title: string
  readonly at: string
  /** A2: the session turn this result belongs to (null when the producer carries no turn fact). */
  readonly turn: number | null
  readonly state: 'read'
  readonly fields: readonly ToolResultField[]
  /** T-W6-01: a structured business payload that already passed the negative-control guards.
   *  Present = the card projection consumes it; `fields` then carries only diagnostics. */
  readonly businessCard?: ToolResultBusinessCard
}

/** T-W6-01: the four structured business outputs with a renderer card home. The DTOs themselves
 *  live in `domain/evo-contracts.ts`; this union only names the projection slot. */
export type ToolResultBusinessCard =
  | { readonly kind: 'commerce-diagnostics', readonly diagnostics: CommerceDiagnosticsDTO }
  | { readonly kind: 'market-insights', readonly items: readonly MarketInsightItemDTO[] }
  | { readonly kind: 'content-review', readonly report: ContentReviewReportDTO }
  | { readonly kind: 'knowledge-coverage', readonly coverage: KnowledgeCoverageSummaryDTO }
  | { readonly kind: 'deterministic-calculator', readonly card: DeterministicCalculatorCardDTO }
  | { readonly kind: 'store-sentiment', readonly card: StoreSentimentSessionCardDTO }
  | { readonly kind: 'deliverable-view', readonly view: DeliverableViewNormalizedV1 }

/** T-W6-01: a business action prepared for the controlled approval flow. The intent stays the
 *  backend whitelist enum; the payload never crosses to the card surface. */
export interface BusinessActionIntentV1 {
  readonly matterRef: string
  readonly businessAction: DiagnosticAction
}

export interface ToolResultUnsupportedView {
  readonly resultId: string
  readonly tool: string
  readonly title: string
  readonly at: string
  /** A2: the session turn this result belongs to (null when the producer carries no turn fact). */
  readonly turn: number | null
  readonly state: 'unsupported'
  /** The declared type, refused by name — shown, never approximated. */
  readonly declaredType: string
}

export type ToolResultsStatus =
  | { readonly state: 'read', readonly results: readonly (ToolResultView | ToolResultUnsupportedView)[] }
  | { readonly state: 'unavailable', readonly reason: string }

/** Ticket 021 (US-085~089): one query, two sections. Matters match locally over Sage's own
 *  records; sessions come from the base's cursor-paginated search — and the two sections never borrow each
 *  other's words: an unmounted query engine is `unavailable`, not "no hits". */
export interface SearchMatterHit {
  readonly matterRef: string
  readonly title: string
  readonly matchedField: 'goal' | 'deliverable' | 'responsibility'
}

export type SearchSessionsSection =
  | { readonly state: 'available', readonly items: readonly { readonly sessionId: string, readonly snippet: string }[], readonly hasMore: boolean, readonly nextCursor?: string }
  /** The deployment does not mount `dsh-session-query`: its own state, never an empty result. */
  | { readonly state: 'unavailable', readonly code: string }
  | { readonly state: 'failed', readonly code: string }

export interface SearchKnowledgeHit {
  readonly id: string
  readonly kind: 'knowledge' | 'wiki'
  readonly title: string
  readonly snippet: string
  readonly baseId: string
}

export interface SearchExpertHit {
  readonly id: string
  readonly title: string
  readonly subtitle: string
}

export interface SearchInboxHit {
  readonly id: string
  readonly title: string
  readonly subtitle: string
  readonly matterRef?: string | null
}

export type SearchOutcome =
  | {
    readonly state: 'read'
    readonly query: string
    readonly matters: readonly SearchMatterHit[]
    readonly sessions: SearchSessionsSection
    readonly knowledgeHits?: readonly SearchKnowledgeHit[]
    readonly expertHits?: readonly SearchExpertHit[]
    readonly inboxHits?: readonly SearchInboxHit[]
  }
  | { readonly state: 'refused', readonly code: string }

/** Ticket 024 (FW-019, US-102~106): one side chat — a child session forked from the matter's main
 *  session. The child has its own context and history; the matter still binds only its main session,
 *  main and side project separately, and nothing merges without an explicit act. */
export interface SideChatRecord {
  readonly sideChatId: string
  /** The forked child session; prompts in the side chat go to THIS session only. */
  readonly sessionId: string
  /** The anchor (no anchor = the whole completed-turn prefix); kept for the record's own trace. */
  readonly atSeq: number | null
  readonly createdAt: string
  readonly execution: 'idle' | 'executing' | 'not-read'
  readonly lastTurnEnd: string | null
}

export interface SideChatsStatus {
  readonly state: 'read' | 'unavailable'
  readonly code: string | null
  readonly items: readonly SideChatRecord[]
}

export type SideChatCreateOutcome =
  | { readonly state: 'created', readonly item: SideChatRecord }
  | { readonly state: 'refused', readonly code: string }

export type SideChatSendOutcome =
  | { readonly state: 'accepted', readonly requestId: string }
  | { readonly state: 'refused', readonly code: string }

export type SideChatReadOutcome =
  | { readonly state: 'read', readonly item: SideChatRecord, readonly channel: SessionChannelStatus }
  | { readonly state: 'refused', readonly code: string }

/** US-105: the explicit carries-back act — the text goes to the MAIN session as a normal prompt. */
export type SideChatReturnOutcome =
  | { readonly state: 'accepted', readonly mainRequestId: string }
  /** The main session MAY already hold this text (the send came back unknown). Not a refusal:
   *  a retry would send it twice, so the surface must say "not confirmed" and offer 核对. */
  | { readonly state: 'unknown', readonly code: string }
  | { readonly state: 'refused', readonly code: string }

/** Ticket 022 (FW-015, US-090~096): the matter list as action-need partitions.
 *
 * A partition is presentation organization over the same projection — no new state store, no
 * approval queue, and the renderer groups only by the `partition` field main derived: it never
 * decides membership itself. Every 待我处理 item names its triggering fact (US-093); 待验收 carries
 * a count and nothing resembling completion semantics (US-094). */
export type MatterListPartition = 'action' | 'in-progress' | 'acceptance'

/** The persisted terminal declaration a matter carries. `completed` and `cancelled` are the two
 *  values the archive store already records (`ground: completed | stopped`); the domain
 *  `BusinessMatterConclusion` uses the same vocabulary. A matter without a terminal record keeps
 *  `null` — the list never derives completion from activity or title. */
export type MatterTerminalState = 'completed' | 'cancelled'

/** The fact that put an item into 待我处理; `ref` points at the record to examine (US-093). */
export type MatterListTrigger =
  | { readonly kind: 'attempt-unknown', readonly ref: string }
  | { readonly kind: 'attempt-failed', readonly ref: string }
  | { readonly kind: 'pending-inputs', readonly ref: string, readonly count: number }

export interface MatterListItem {
  /** The matter reference once one exists; otherwise the draft id the matter is forming from. */
  readonly itemId: string
  readonly matterRef: string | null
  readonly title: string
  /** R4: the workspace this matter is linked to, from the main-owned link store. Null when the
   *  matter has no default link — it is never inferred from a path or a title. */
  readonly workspaceRef: string | null
  /** R4: the linked workspace's display title, read from the folded workspace list. Null when the
   *  list has not been read this session or the link is gone; the row still renders. */
  readonly workspaceTitle: string | null
  readonly partition: MatterListPartition
  /** Non-empty exactly when the partition is `action`; empty otherwise. */
  readonly triggers: readonly MatterListTrigger[]
  /** Count only — the first release defines no acceptance semantics (US-094). */
  readonly acceptanceCandidateCount: number
  /** Ticket 029 gives it its fact source: the archive store's entry for this matterRef
   *  (`archivedOf`). The lifecycle is presentation membership only — it is not the session's
   *  pause fact and not any hide preference (US-154). */
  readonly lifecycle: 'active' | 'archived'
  /** The persisted terminal declaration, read from the same archive entry's `ground`.
   *  `null` when no terminal record exists — never inferred from partition or archive alone. */
  readonly terminal: MatterTerminalState | null
  /** The active expert binding plus the experts who already reviewed this matter, both from
   *  persisted records (context binding `activePresetId`, review reports `expertIds`). Empty means
   *  no binding was ever recorded — the row renders no avatar. */
  readonly expertIds: readonly string[]
  readonly updatedAt: string
  /** S2-7/S2-8 (Figma 备注帧 24/25): the matter-admin pin fact. False when the admin store
   *  has no pin for this matter — never inferred from order or title. */
  readonly pinned: boolean
  /** S2-6 (Figma 备注帧 25): derived unread — true only when the admin store holds a
   *  `readAt` earlier than this item's `updatedAt`. A matter never marked reads as read;
   *  new activity after the last mark-read flips it back. */
  readonly unread: boolean
  /** S047–S053 (DB-7): the inbox link projected from the newest channel message bound to
   *  this matter. Absent means the matter did not arrive through a channel — the @ 与指派
   *  and 外部消息 filters then honestly exclude it. */
  readonly inbox?: MatterInboxLink
}

/** The channel-origin facts one matter carries into the 收件 filters. `source` names the
 *  channel and sender; `assignee`/`delegate`/`handoverNote` are the S048/S053 fields —
 *  all null until a real message or annotation sets them. */
export interface MatterInboxLink {
  readonly source: {
    readonly channelType: InboxChannelType
    readonly channelId: string
    readonly senderName: string
  }
  readonly assignee: string | null
  readonly delegate: string | null
  readonly handoverNote: string | null
}

/**
 * ADR-0441 / B6: one Playbook — a named orchestration a user saved, and later runs from automation.
 *
 * The frame chain is 22 (存为 Playbook, from an accepted delivery) → 59 (自动化编辑 › 运行 Playbook).
 * A Playbook is deliberately a *reference* to the steps that produced it, not a copy of any matter,
 * expert or delivery fact: those keep their own owners. What the Playbook owns is the name, the
 * ordered step list the author approved, and where it came from.
 */
export interface PlaybookStep {
  /** 1-based position as authored; stored so a reorder is visible rather than implied by array order. */
  readonly ordinal: number
  /** What this step asks an agent to do. Free text, bounded. */
  readonly instruction: string
  /** The expert lane this step belongs to; null when the author did not pin one. */
  readonly expertRef: string | null
  /** ADR-0493 P3: 1-based ordinals of prerequisite steps. Absent = sequential (depends on ordinal-1);
   *  empty array `[]` = no prerequisites (runs in parallel from wave 1). */
  readonly dependsOn?: readonly number[]
  /** A26 (ADR-0523): optional step role (`executor` default; `verifier` enforces independent review). */
  readonly role?: 'executor' | 'verifier'
}

export interface PlaybookRecord {
  readonly playbookRef: string
  readonly name: string
  readonly steps: readonly PlaybookStep[]
  /** Where it was saved from — frame 22 saves from an accepted delivery; Store V2 saves from an AccessPlan. */
  readonly savedFrom: 'delivery' | 'orchestration' | 'store_access_plan'
  readonly accessPlanSource?: {
    readonly planCode: string
    readonly slug: string
    readonly version: string
  }
  readonly createdAt: string
}

export interface PlaybookListStatus {
  readonly state: 'read' | 'unavailable'
  readonly playbooks: readonly PlaybookRecord[]
  readonly reason: string | null
}

/** ADR-0493 D2: per-step execution status in a Playbook run. `unrun` is the honest default until
 *  an execution engine records actual step progress. */
export type PlaybookRunStepStatus = 'unrun' | 'running' | 'succeeded' | 'failed' | 'skipped'

export interface PlaybookRunStepRecord {
  readonly ordinal: number
  readonly instruction: string
  readonly expertRef: string | null
  readonly status: PlaybookRunStepStatus
  /** Completion evidence (session that finished the turn); null until a turn actually ended. */
  readonly outputRef: string | null
  /** ADR-0493 D12: the delivery receipt. Distinct from completion — an ack never proves success. */
  readonly ackRef?: string | null
  readonly reason: string | null
  readonly startedAt: string | null
  readonly endedAt: string | null
  /** ADR-0493 P3: prerequisite step ordinals preserved on the run record for DAG handoff projection. */
  readonly dependsOn?: readonly number[]
  /** A26 (ADR-0523): optional step role (`executor` | `verifier`) and bounded output summary for downstream handoff. */
  readonly role?: 'executor' | 'verifier'
  readonly handoffSummary?: string | null
}

/** One run of a Playbook from automation (frame 59). The run is a record, not a promise. */
export interface PlaybookRunRecord {
  readonly runRef: string
  readonly playbookRef: string
  readonly playbookName: string
  readonly stepCount: number
  readonly startedAt: string
  /** ADR-0493 P1: step-level execution records; absent on legacy runs written before P1. */
  readonly steps?: readonly PlaybookRunStepRecord[]
}

/** ADR-0441: what a save or a run actually did. `refused` carries its own reason code. */
export type PlaybookOutcome =
  | { readonly state: 'saved', readonly playbook: PlaybookRecord }
  | { readonly state: 'started', readonly run: PlaybookRunRecord }
  | { readonly state: 'deleted', readonly playbookRef: string }
  | { readonly state: 'refused', readonly code: string }

/** ADR-0438 / B2 + ADR-0439: the two usage readings, kept apart on purpose.
 *
 *  `plan` is the vendor's quota (remaining / total) — a billing fact this app has no provider for.
 *  `tokens` is what the local turns actually consumed, read from the same `contextPressure`
 *  projection the session chip already shows. They answer different questions and must never be
 *  written into each other: filling `plan.remaining` from a token count would claim a quota that
 *  was never read, and a 0% bar is how a user ends up believing they have room.
 *
 *  Each half carries its own honest state, so "tokens known, quota unknown" is expressible —
 *  that is exactly the situation a local-only install is in. */
export type UsageStatus =
  | {
    readonly state: 'read'
    readonly plan: { readonly remaining: number, readonly total: number }
    readonly resources: { readonly remaining: number, readonly total: number }
    readonly readAt: string
  }
  | { readonly state: 'unavailable', readonly reason: string }

/** ADR-0439: what the turns actually consumed, from `contextPressure`. `state: 'read'` means at
 *  least one of the two numbers came from the host; a null field is "that one was not sent",
 *  never zero. */
export type UsageTokensStatus =
  | {
    readonly state: 'read'
    /** The latest turn's context pressure, in tokens. Null when the host did not send it. */
    readonly pressureTokens: number | null
    /** The model's context window, in tokens. Null when the host did not send it. */
    readonly contextWindow: number | null
    readonly readAt: string
  }
  | { readonly state: 'unavailable', readonly reason: string }

export interface MatterListState {
  readonly state: 'read' | 'unavailable'
  /** unavailable-first: no store, no list — never fixture rows (US-096). */
  readonly code: string | null
  readonly items: readonly MatterListItem[]
  /** `all` is the visible roster size; the five state chips read these exact fields. The three
   *  active partitions count only non-terminal items, so a terminal row is never also 进行中. */
  readonly counts: {
    readonly all: number
    readonly action: number
    readonly inProgress: number
    readonly acceptance: number
    readonly completed: number
    readonly cancelled: number
  }
}

/** Ticket 006: the outcome of stop/resume. `drained` went back to 待继续; `consumed` was taken by
 *  the race and is frozen as such. Ticket 007: `interrupted` means a re-pause landed mid-resume —
 *  the already-dispatched items stand, the rest stay pending, and nothing further was sent. */
export interface SessionControlOutcome {
  readonly state: 'stopped' | 'resumed' | 'interrupted' | 'refused'
  readonly paused: boolean
  readonly drained: readonly string[]
  readonly consumed: readonly string[]
  readonly dispatched?: readonly string[]
  readonly code: string | null
  /** Ticket 007: the pending-list revision the dispatch closed under (queue accounting version). */
  readonly revision?: number
}

/** Ticket 011 (US-065~070): one matter ↔ workspace association, with its named trail. */
export interface MatterLinkView {
  readonly matterRef: string
  readonly workspaceRef: string
  readonly workspacePath: string
  readonly linkedAt: string
  readonly isDefault: boolean
}

export interface MatterLinkTrailRecord {
  readonly linkId: string
  readonly at: string
  readonly action: 'linked' | 'unlinked' | 'default-set' | 'default-cleared'
  readonly matterRef: string
  readonly workspaceRef?: string
  readonly actorRef: string
}

export interface MatterLinkState {
  readonly state: 'read' | 'unavailable'
  readonly code?: string | null
  readonly links: readonly MatterLinkView[]
  readonly trail: readonly MatterLinkTrailRecord[]
}

/** Ticket 002 (US-011): unlocked projects the device's drafts; locked says nothing about them.
 *  P0-5-T2a: `code` carries the admission's own named cause on a refusal (e.g.
 *  `policy-provider-unavailable`) so the renderer can tell "no policy provisioned" apart from
 *  a generic unavailability. Omitted when the cause is the generic one. */
export interface DraftStatus {
  readonly state: 'unlocked' | 'locked' | 'unavailable'
  readonly drafts: readonly DraftView[]
  readonly code?: string
}

/** The custody action a confirmed draft produces; built by main, never by the renderer (US-004). */
export interface DraftConversionRequest {
  readonly draftId: string
  readonly matterId: string
  readonly revisionId: string
  readonly payload: Readonly<Record<string, string>>
  /** Main-owned content revision at preparation time; omitted by legacy callers. */
  readonly draftVersion?: number
}

export type DraftConvertOutcome =
  | { readonly state: 'converted', readonly draftId: string, readonly matterRef: string }
  /** Ticket 003 (US-119): the creation may have taken effect; the surface offers 核对 only. */
  | { readonly state: 'unknown', readonly draftId: string, readonly correlation: string }
  | { readonly state: 'refused', readonly draftId: string | null, readonly code: string }
  /** A pipeline denial keeps the command's own stage so the surface can word it like any command. */
  | { readonly state: 'denied', readonly draftId: string, readonly code: string, readonly stage: string, readonly retryable: boolean }

/** Ticket 025 (US-124): the prepared single card, or the honest refusal while unwired. */
export type ActionConfirmationPrepareOutcome =
  | { readonly state: 'prepared', readonly card: ActionConfirmationCard }
  | { readonly state: 'refused', readonly code: 'confirmation-unavailable' | (string & {}) }

/** T-W6-01: a prepared business action carries the approval card the ActionDock renders. */
export type BusinessActionPrepareOutcome =
  | { readonly state: 'prepared', readonly card: ApprovalCardView }
  | { readonly state: 'refused', readonly code: string }

/** Ticket 025: the draft flow's card; refusals mirror the convert gate's own states. */
export type DraftConfirmationOutcome =
  | { readonly state: 'prepared', readonly draftId: string, readonly card: ActionConfirmationCard }
  | { readonly state: 'refused', readonly draftId: string | null, readonly code: string }
  /** B2: the main-owned admission refused before the draft was read or a card minted. Carries the
   *  same staged shape as the convert denial so the surface words both routes alike. */
  | { readonly state: 'denied', readonly draftId: string, readonly code: string, readonly stage: string, readonly retryable: boolean }

/** Figma kickoff 规划卡（帧 04）：七段结构化计划。内容由工具会话一次 agent 回合生成，
 *  是草稿而非确定性规格——渲染端必须标注「AI 生成，确认前可编辑」。 */
export interface KickoffPlan {
  readonly goal: string
  readonly scope: string
  readonly deliverable: string
  readonly constraints: string
  readonly acceptance: string
  readonly capabilityGaps: string
  readonly executionPlan: string
}

export type KickoffPlanOutcome =
  | { readonly state: 'read', readonly plan: KickoffPlan }
  | { readonly state: 'unavailable', readonly code: string }
  | { readonly state: 'denied', readonly draftId: string, readonly code: string, readonly stage: string, readonly retryable: boolean }
  | { readonly state: 'refused', readonly draftId: string | null, readonly code: string }

/** Ticket 003: asking the same request — never a second creation — what actually happened. */
export type DraftReconcileOutcome =
  | { readonly state: 'settled', readonly draftId: string, readonly matterRef: string }
  | { readonly state: 'unknown', readonly draftId: string, readonly code: string }
  | { readonly state: 'failed', readonly draftId: string, readonly code: string }

export interface ReadoutDomainStores {
  readonly briefs: number
  readonly specs: number
  readonly outcomes: number
  readonly goals: number
  readonly schedules: number
  readonly flowRuns: number
  readonly reviews: number
  readonly dreams: number
  readonly auditEvents: number
  readonly metricsIndicators: number
}

export interface ReadoutState {
  readonly visibility: ReadoutVisibility
  readonly plugins: ReadoutPlugins
  readonly knowledge: ReadoutKnowledge
  /** QDR.P07: the collaboration list; `unavailable` names the store, never an empty list. */
  readonly collaboration: ReadoutCollaboration
  readonly diagnostics: ReadoutDiagnostics
  readonly domainStores?: ReadoutDomainStores
}

/** One main-owned read of the readout; the service's own last command rides along so the
 *  diagnostics block never needs a second home for it. */
export type ReadoutProvider = (context: { readonly lastCommand: ServiceCommandStatus | null }) => ReadoutState

export interface ToolCatalogConnectorGrantsByClass {
  readonly readonly: number
  readonly feedback: number
  readonly write: number
  readonly all: number
}

/** A11 / MKB-07: one model-visible tool row. `source` stays two-valued because the runtime registry
 *  carries no origin field — `mcp` is the `mcp__` name prefix and `shared` is every other
 *  global registration (builtin or preset), which the registry cannot tell apart. */
export interface ToolCatalogEntry {
  readonly name: string
  readonly description: string
  /** Parameter names projected from the tool's JSON Schema; the full schema stays in the host. */
  readonly parameterNames: readonly string[]
  readonly requiredParameters: readonly string[]
  readonly source: 'mcp' | 'shared'
  /** The connector id parsed from `mcp__<connector>__<tool>`; null for every shared tool. */
  readonly connectorId: string | null
  /** Live connector-scope approval grants covering this connector; null when the grant ledger
   *  is unreadable or the tool has no connector — `grantsState` says which. */
  readonly connectorGrants: number | null
  readonly toolClass?: McpToolClass
  readonly connectorGrantsByClass?: ToolCatalogConnectorGrantsByClass
}

/** A11: the global tool catalog. `scope: 'global'` is the layer every session inherits; a
 *  preset that registers tools on its own agent scope does not appear here. */
export type ToolsCatalogStatus =
  | {
      readonly state: 'read'
      readonly source: 'tools-catalog'
      readonly scope: 'global'
      readonly entries: readonly ToolCatalogEntry[]
      readonly grantsState: 'read' | 'unavailable'
    }
  | { readonly state: 'unavailable', readonly source: 'tools-catalog', readonly code: string }

/** A07: one completed compaction transaction as the durable log records it. `shadowedTokens` is
 *  the token-meter's heuristic price of the replaced history — never a provider bill, and never
 *  derived from the provider's own token accounting. The threshold that triggered an auto
 *  compaction is not persisted, so this view cannot answer "why now". */
export interface SessionCompactionView {
  /** Unix epoch ms of `compaction/end`; null when the event carried no time. */
  readonly at: number | null
  /** `manual` when the transaction opened outside a turn (a `/compact` between turns). */
  readonly trigger: 'auto' | 'manual'
  /** `summary` when the transaction wrote a summary; `prune` when it only pruned tool results;
   *  `none` when it ended without either (only reachable on failure). */
  readonly kind: 'summary' | 'prune' | 'none'
  readonly shadowedTokens: number | null
  /** The summary call's own route (absent for prune-only or failed transactions). */
  readonly provider: string | null
  readonly model: string | null
  /** The summary request's provider usage, when reported. */
  readonly inputTokens: number | null
  readonly outputTokens: number | null
  /** `compaction/end.error` when the transaction failed. */
  readonly error: string | null
}

/** B03 read half: the device runtime-capabilities view riding the state poll. The write stays
 *  on `/.sage/knowledge/bases` (`runtime-capabilities-update`); this slot is the only renderer
 *  read of the `$SAGE_ROOT/preferences/runtime-capabilities.json` facts. */
export type RuntimeCapabilitiesStatus =
  | {
      readonly state: 'read'
      readonly sandboxMode: 'workspace-write' | 'read-only'
      readonly agentTeamEnabled: boolean
      readonly worktreeIsolationEnabled: boolean
      readonly sessionSearchEnabled: boolean
      readonly commerceOperatorsMcpEnabled: boolean
      readonly knowledgeRecallMcpEnabled?: boolean
      readonly companionBrowserEnabled: boolean
      readonly pairingCode: string | null
      readonly pairingExpiresAt: string | null
      readonly pairingAllowLan?: boolean
      readonly pairingUrl?: string | null
      readonly pairingLanEnabled?: boolean
      readonly pairingQrSvg?: string | null
      readonly embeddingConfig?: {
        readonly enabled: boolean
        readonly baseUrl: string
        readonly model: string
        readonly hasApiKey: boolean
      }
      readonly workspaceLock?: {
        readonly locked: boolean
        readonly reason: string | null
        readonly lockedAt: string | null
        readonly hasPassphrase: boolean
      }
    }
  | { readonly state: 'unavailable'; readonly code: 'runtime-capabilities-unavailable' }

export interface SageServiceState {
  readonly service: ServiceStatus
  /** Explicit selection state. Reading this field never activates or replaces a context. */
  readonly activeContext: ActiveMatterContextStatus
  /** The one matter projection slot (WT-02D.1): fixture-filled only under an explicit fixture mode; null = stable unavailable, never a placeholder. */
  readonly matter: SageMatterViewState | null
  readonly runtime: SageViewState | null
  /** Ticket 030: the live agent-preset roster as main observed it; never a market listing. */
  readonly capability: CapabilityStatus
  /** Ticket 017: the model-config view as main classified it; structure and state only. */
  readonly modelConfig: ModelConfigStatus
  /** Ticket 010: the most recent adopt attempt main observed, or null when none ran in this process. */
  readonly workspaceAdoption: WorkspaceAdoptOutcome | null
  /** Ticket 012: the workspace list folded from the follow stream. */
  readonly workspaces: WorkspaceListStatus
  /** Ticket 012 (write half): the most recent workspace mutation main ran, or null when none ran. */
  readonly workspaceMutation: WorkspaceMutationOutcome | null
  /** Ticket 013: the last candidate listing main produced, or null when none ran in this process. */
  readonly fileCandidates: FileCandidateStatus | null
  /** Ticket 013: the in-process reference records (this run only), each with its creation version. */
  readonly fileReferences: readonly FileReferenceRecord[]
  /** Ticket 013: the most recent reference use, or null when none ran. */
  readonly fileReferenceUse: FileReferenceUse | null
  /** Ticket 026: the four rear read-only families, classified once by main. */
  readonly readout: ReadoutState
  /** Ticket 011: the matter ↔ workspace associations and their operation trail. */
  readonly matterLinks: MatterLinkState
  /** Ticket 005: the matter's session channel — ack, execution state, and the reconciled text. */
  readonly sessionChannel: SessionChannelStatus
  /** Ticket 020: the device's display preferences (both entries read this one slot). */
  readonly preferences: PreferencesStatus
  /** Ticket 046: the eleven read-only leaf settings pages. */
  readonly settingsLeaves: readonly SettingsLeaf[]
  /** B03 (ADR-0526): sandbox mode, native-capability toggles and the live pairing code —
   *  the read half of `runtime-capabilities-update`. */
  readonly runtimeCapabilities: RuntimeCapabilitiesStatus
  /** Ticket 014: this run's attachment items (candidates and records); content-addressed refs only. */
  readonly attachments: AttachmentStatus
  /** Ticket 015: artifact cards from observed file changes + the one side-preview state. */
  readonly artifacts: ArtifactStatus
  /** ADR-0439: the tokens the local turns consumed, from the same `contextPressure` projection
   *  the session chip reads. Separate from `usage` because a token count is not a quota. */
  readonly usageTokens: UsageTokensStatus
  /** NA-03 (ADR-0593): local device token limits & current consumption / alert state. */
  readonly localTokenLimits?: LocalTokenLimitStatus
  /** ADR-0441 / B6: the saved Playbooks and the runs they produced. */
  readonly playbooks: PlaybookListStatus
  readonly playbookRuns: readonly PlaybookRunRecord[]
  /** ADR-0438 D8 / B2: the device's plan quota, read once by main from the Host surface.
   *
   *  Three states, never a zero stand-in: `read` carries real numbers, `unavailable` names the
   *  reason the numbers do not exist, and there is no fourth "assume empty". The renderer must not
   *  derive a budget from anything else — the S12 playbook already records that a quota category
   *  cannot be explained while its reading is unwired.
   *
   *  Only `remaining`/`total` are carried: the Host surface exposes exactly those two, and a
   *  billing breakdown has no provider at all, so it stays out rather than being invented. */
  readonly usage: UsageStatus
  /** R5: the device's acceptance decisions and locked artifact versions, or the named store
   *  unavailable. The read rides the state poll; the write is `POST /.sage/acceptance/decide`. */
  readonly acceptance: AcceptanceStatus
  /** R10: the device's notifications, read from one sealed ledger. */
  readonly notifications: NotificationStatus
  /** R11: the saved automations, their run ledger, and main's live scheduler state. */
  readonly automation: AutomationStatus
  /** T9: the event-driven domain — Tickets and the armed Source roster. */
  readonly domain: DomainStatus
  /** Ticket 022: the matter list, partitioned by action need (derived in main, never in the view). */
  readonly matterList: MatterListState
  /** Ticket 024: the current matter's side chats, as derived records (US-103). */
  readonly sideChats: SideChatsStatus
  /** Figma review domain (S023): the active matter's review reports + findings, or the named
   *  store unavailable. The read rides the state poll; writes are `POST /.sage/reviews`. */
  readonly reviews: ReviewStatus
  /** S002: the first-run guide gate fact. Optional — absent means the composition did not
   *  provide it; the renderer must not read absence as "incomplete". */
  readonly onboarding?: OnboardingGateStatus
  /** Ticket 027: the matter edit drafts (controlled info only; the bytes stay in main). */
  readonly editDrafts: EditDraftStatus
  /** Ticket 029: the matter administration facts (archive entries, trail, last rename/batch). */
  readonly matterAdmin: MatterAdminStatus
  /** Ticket 031: the run monitor — four axes, same session projection as the conversation card. */
  readonly runMonitor: RunMonitorView
  /** Ticket 032: the Sage-owned plans (deliverables) with their per-step readiness facts. */
  readonly plans: PlansStatus
  /** Ticket 033: typed tool results, rendered by Sage-owned components (provider unwired ⇒ unavailable). */
  readonly toolResults: ToolResultsStatus
  /** Ticket 009: the cold-history readout (same seam as the session channel; pure page reads). */
  readonly sessionHistory: SessionHistoryStatus
  /** Ticket 034: the live clarification cards + the recorded answer receipts (relay-backed). */
  readonly sessionClarifications: ClarificationStatus
  /** Ticket 035: the message anchors (turn jump points) + the last located target. */
  readonly sessionAnchors: SessionAnchorsStatus
  /** Ticket 036: the sent-message edit versions + their submission states. */
  readonly sessionEdits: SessionEditsStatus
  /** A2-5: the matter's flagged message keys for the reply-menu 「标为重要」 annotation. */
  readonly sessionMessageFlags: SessionMessageFlagsStatus
  /** Ticket 038: the read-only skill/plugin selectors + this request's carried references. */
  readonly inputSelections: InputSelectionsStatus
  /** Ticket 039: the plan/goal mode projection (logged state + queued selection). */
  readonly sessionPlanMode: SessionPlanModeStatus
  /** Ticket 041: the external-authorization waits + their recorded decisions. */
  readonly sessionApprovals: ApprovalStatus
  /** Ticket 042: the model-queue verdict (queued / retrying / ready) from service facts. */
  readonly modelQueue: ModelQueueStatus
  /** Ticket 043: the read-only integrated-terminal surface (sessions + bounded scrollback). */
  readonly terminal: TerminalStatus
  /** Ticket T3: the read-only background-job roster (owner-fenced list + bounded output ring). */
  readonly jobs: JobsStatus
  /** Ticket T4: the durable Host reminder catalog (active + inactive, with Session bindings). */
  readonly scheduleCatalog: ScheduleCatalogStatus
  /** A11: the read-only tool catalog over the global registry layer. */
  readonly toolsCatalog: ToolsCatalogStatus
  /** Ticket 048: the recorded feedback receipts (in-memory; verify reads them, never resubmits). */
  readonly feedback: FeedbackStatus
}

/** READ-01A: renderer values remain candidates until a main-owned projection-read runner binds
 * them to one fresh request scope. Opaque ids are resolved only after policy admission. */
export type ProjectionReadCandidate =
  | { readonly kind: 'active-matter' }
  | { readonly kind: 'collection'; readonly collection: 'state' | 'search' }
  | { readonly kind: 'workspace'; readonly workspaceRoot: string }
  | { readonly kind: 'matter-workspace'; readonly matterRef: string; readonly workspaceRoot: string }
  | {
      readonly kind: 'opaque'
      readonly resource: 'file-reference' | 'artifact' | 'current-artifact' | 'edit-draft'
      readonly id?: string
    }

export type ProjectionReadRouteRunner = (
  intent: ProjectionReadIntent<ProjectionReadCandidate>,
  /** The matter-bound scope, or `null` for the pre-selection device aggregation read
   *  (ADR-0324): that read carries no matter fact, so it passes no scope. */
  read: (scope: ProjectionReadScope | null) => Promise<ProjectionReadValue>,
) => Promise<ProjectionReadAdmissionResult<Response>>

export interface ServiceProviders {
  /** READ-01A: every read-only product route enters this runner before invoking its raw provider. */
  readonly runProjectionRead?: ProjectionReadRouteRunner
  readonly readState: () => Promise<Response>
  /** Stable state-route denial that performs no provider, store or Host read. */
  readonly readBlockedState: () => Promise<Response>
  /** T02: the local-system bootstrap read — device facts only, behind its own admission
   *  (caller + ready/uncontaminated frame + unmoved generation); never a business read. */
  readonly bootstrapRead: () => Promise<Response>
  /** Device-local preferences use the same local-system admission family, but keep their own
   *  exact DTO and route-specific unavailable code. */
  readonly devicePreferencesRead: () => Promise<Response>
  /** The local settings families — one path, two method records. The read half rides
   *  the local-system read admission; the write half rides the write-side admission; both keep
   *  their own exact DTO and the route-specific settings-unavailable code. */
  readonly settingsRead: () => Promise<Response>
  readonly settingsWrite: (request: SettingsWriteRequest) => Promise<Response>
  /** T12: the local knowledge-base write half. The read half rides `/.sage/state`'s readout. */
  readonly knowledgeWrite: (request: KnowledgeBaseCreateRequest) => Promise<Response>
  /** R8: the detail half of the same family — open one base and read its entries. The list half
   *  stays on the state readout; this port only answers a named base. */
  readonly knowledgeRead: (request: { readonly baseId: string }) => Promise<Response>
  /** A07 / E2E-12: explicit on-demand repoWiki generation for one admitted workspace. */
  readonly repoWikiGenerate: (request: RepoWikiGenerateRequest) => Promise<Response>
  /** BR-65: main-owned source picks for the two byte-carrying knowledge writes. The pick
   *  opens the native dialog in main, admits the source and issues the submit token. */
  readonly importSourcePick: () => Promise<Response>
  readonly skillSourcePick: () => Promise<Response>
  /** R5: the acceptance write half. The read half rides `/.sage/state`'s `acceptance` slot. */
  readonly acceptanceDecide: (request: AcceptanceDecisionRequest) => Promise<Response>
  /** R10: the notification write half. The read half rides `/.sage/state`'s `notifications` slot. */
  readonly notificationWrite: (request: NotificationWriteRequest) => Promise<Response>
  /** R11: the automation write half. The read half rides `/.sage/state`'s `automation` slot. */
  readonly automationWrite: (request: AutomationWriteRequest) => Promise<Response>
  /** T9: the domain Ticket decide write. The read half rides `/.sage/state`'s `domain` slot. */
  readonly domainWrite: (request: DomainTicketWriteRequest) => Promise<Response>
  /** R12: the exportable diagnostic bundle — versions, platform and check tri-states only. */
  readonly diagnosticsExport: () => Promise<Response>
  /** NA-06: reveal the main-owned crash-dumps directory in OS file manager without leaking path. */
  readonly diagnosticsOpenCrashDumps: () => Promise<Response>
  /** CUX-15 (B5): cross-matter attention aggregation (approvals -> clarifications -> failed). */
  readonly attentionRead: () => Promise<Response>
  /** R13: the artifact version history and the two-version diff, both over the one confirmed
   *  version the artifact store observed. */
  readonly artifactVersions: (request: {
    readonly artifactId?: string
    readonly scope?: 'all'
    readonly download?: boolean
  }) => Promise<Response>
  readonly artifactDiff: (request: { readonly artifactId: string, readonly fromVersion: string, readonly toVersion: string }) => Promise<Response>
  /** QDR.P07: the collaboration write half (project / issue create + status move). The read half
   *  rides `/.sage/state`'s readout, same split as the knowledge family. */
  readonly collaborationWrite: (request: CollaborationWriteRequest) => Promise<Response>
  /** P04: the local extensions store read — the user-layer plugin declarations as a closed
   *  per-category state; categories without a home answer their own named unavailable. */
  readonly extensionsRead: () => Promise<Response>
  /** T6: the MCP server layer — `/.sage/extensions/mcp` read + write. */
  readonly mcpRead: () => Promise<Response>
  readonly mcpWrite: (request: McpRouteWriteRequest) => Promise<Response>
  /** T16 (ADR-0477): the community plugin catalog proxy read — main fetches the public
   *  dsh-plugin-catalog CDN index, trims and query-filters it behind local-system
   *  admission; absent keeps the named plugin-catalog denial. */
  readonly extensionsCatalogRead: (request: PluginCatalogQuery) => Promise<Response>
  /** T17 (ADR-0486): the generational plugin install — POST submits one install into the
   *  staging ledger + a new-generation transaction; GET reads the current job and the
   *  ledger folded with active-generation proof. */
  readonly pluginInstallRead: () => Promise<Response>
  readonly pluginInstallWrite: (request: PluginInstallRouteRequest) => Promise<Response>
  /** Figma expert directory: custom experts (`USR-`) and user teams, device-local catalogue
   *  data behind local-system admission. Reads answer the store's own rows; writes are the
   *  six named acts above. */
  readonly expertsRead: () => Promise<Response>
  readonly expertsWrite: (request: ExpertWriteRequest) => Promise<Response>
  readonly teamsRead: () => Promise<Response>
  readonly teamsWrite: (request: TeamWriteRequest) => Promise<Response>
  /** Figma memory domain (S070): personal memory items + auto-memory/distill-model settings,
   *  device-local behind local-system admission. Reads answer the store's own rows plus the
   *  effective settings; writes are the four named acts above. */
  readonly memoryRead: () => Promise<Response>
  readonly memoryWrite: (request: MemoryWriteRequest) => Promise<Response>
  /** Figma workspace-rules domain (帧 17): workspace-scoped convention rules with
   *  append-only version history. Same device-local admission family; absent provider
   *  answers the named store denial. */
  readonly workspaceRulesRead: () => Promise<Response>
  readonly workspaceRulesWrite: (request: WorkspaceRuleWriteRequest) => Promise<Response>
  /** T6-5 (W3): workspace storefront draft preview + publish behind local-system admission. */
  readonly storefrontDraftWrite: (request: StorefrontDraftRequest) => Promise<Response>
  /** Figma review domain (S023): review reports + findings under matters/. Same
   *  device-local admission family; absent provider answers the named store denial. */
  readonly reviewRead: () => Promise<Response>
  readonly reviewWrite: (request: ReviewWriteRequest) => Promise<Response>
  /** Figma knowledge-graph domain (S042): the merged graph read (business stores +
   *  materialized expert nodes + computed collaboration edges) and the business-family
   *  writes. Same device-local admission family; absent provider answers the named denial. */
  readonly knowledgeGraphRead: () => Promise<Response>
  readonly knowledgeGraphWrite: (request: GraphWriteRequest) => Promise<Response>
  /** Figma inbox-channel domain (S051/S052): device-local channel configuration and
   *  wake policy. Same local-system family; the poll runner reports attempts through
   *  channel-poll-record — message ingestion is a separate later slice. */
  readonly inboxChannelsRead: () => Promise<Response>
  readonly inboxChannelsWrite: (request: InboxChannelWriteRequest) => Promise<Response>
  /** Figma inbox-message domain (S047–S053): the inbound message ledger — poll-runner
   *  appends, the 收件 page reads. Same local-system family; reads answer the whole
   *  ledger, writes are the four named acts above. */
  readonly inboxMessagesRead: () => Promise<Response>
  readonly inboxMessagesWrite: (request: InboxMessageWriteRequest) => Promise<Response>
  /** Figma billing domain (S064/S066): local-estimate records and the editable price
   *  book, device-local behind local-system admission. Reads answer records plus the
   *  effective price book; writes are the two named acts above. */
  readonly cloudCommerceRead: (request: import('./cloud-commerce-contracts.js').CloudCommerceRequest) => Promise<Response>
  readonly cloudCommerceAction: (action: import('./cloud-commerce-contracts.js').CloudCommerceAction) => Promise<Response>
  readonly billingRead: () => Promise<Response>
  readonly billingWrite: (request: BillingWriteRequest) => Promise<Response>
  /** CTX-01B: explicit user selection; no GET, send or link route may call this implicitly. */
  readonly selectActiveMatter: (request: ActiveMatterSelectionRequest) => Promise<Response>
  /** WSX-06 (ADR-0587 D2): read-only directory picker issuing a single-use candidateToken without calling Host. */
  readonly pickWorkspace: () => Promise<Response>
  /** Ticket 010: pick an existing directory and adopt it; never creates a directory.
   *  ADR-0449: `{ mode: 'unassigned' }` adopts Sage's own 「未关联工作区」 directory without a dialog.
   *  WSX-06: `{ candidateToken }` consumes a verified pick token minted by `pickWorkspace`. */
  readonly adoptWorkspace: (request?: WorkspaceAdoptRequest) => Promise<Response>
  /** Ticket 012 (write half): rename / delete-registration / reorder, each over the bridge. */
  readonly mutateWorkspace: (request: WorkspaceMutationRequest) => Promise<Response>
  /** Ticket 013: list candidates inside one adopted workspace. */
  readonly listFileCandidates: (request: { readonly workspaceRoot: string, readonly path: string, readonly includeDirectories?: boolean }) => Promise<Response>
  /** Ticket 013: create a reference from a candidate path — a stat, never a content read. */
  readonly createFileReference: (request: { readonly workspaceRoot: string, readonly path: string }) => Promise<Response>
  /** Ticket 013: use a reference — re-stat first, then (only if unchanged) read the content. */
  readonly useFileReference: (request: { readonly referenceId: string, readonly offset?: number, readonly limit?: number }) => Promise<Response>
  /** Ticket 002: the draft surface — one route per verb, none of them a matter action by itself.
   *  R7: a create may name the message it was forked from; the store persists it with the draft. */
  readonly createDraft: (request: { readonly rawInput: string, readonly forkSource?: ForkSource }) => Promise<Response>
  readonly updateDraft: (request: {
    readonly draftId: string
    readonly fields?: { readonly goal?: string, readonly deliverable?: string, readonly responsibility?: string }
    readonly clarification?: string
    readonly selectedEntryIds?: readonly string[]
  }) => Promise<Response>
  /** Ticket 002: confirm — builds the custody action, runs the same pipeline, records the receipt.
   *  Ticket 025: once the confirmation store is wired, it also carries the one-time credential. */
  readonly convertDraft: (request: { readonly draftId: string, readonly confirmationId?: string }) => Promise<Response>
  /** Ticket 025: prepare the single pre-execution card for one exact intent / for the draft. */
  readonly prepareActionConfirmation: (intent: SageActionIntentV2 | BusinessActionIntentV1) => Promise<Response>
  readonly prepareDraftConfirmation: (request: { readonly draftId: string }) => Promise<Response>
  readonly kickoffPlanDraft: (request: { readonly draftId: string }) => Promise<Response>
  /** Ticket 011: the named link operations — add, remove, set/clear the default environment. */
  readonly linkWorkspace: (request: { readonly action: 'link' | 'unlink' | 'set-default', readonly matterRef: string, readonly workspaceRef?: string }) => Promise<Response>
  /** Ticket 003: reconcile the open creation attempt of one draft (same request, no replay). */
  readonly reconcileDraft: (request: { readonly draftId: string }) => Promise<Response>
  /** Ticket 005 (US-012): admit one prompt; the answer is an acknowledgement, nothing more. */
  readonly sendSessionPrompt: (
    request: {
      readonly matterRef: string
      readonly workspaceRoot: string
      readonly text: string
      readonly mode?: 'queue' | 'steer'
      readonly agentPreset?: string
      readonly knowledgeSelection?: import('../domain/evo-contracts.js').KnowledgeSelectionIntent
      readonly clientRequestId?: string
      readonly excludeMemoryForTurn?: boolean
    },
    idempotency?: import('./session-send-idempotency.js').SessionSendIdempotencyLedger,
  ) => Promise<Response>
  /** Ticket 006: stop (cancel + drain into 待继续) and resume (dispatch in order). */
  readonly stopSession: (request: { readonly matterRef: string, readonly subSessionId?: string }) => Promise<Response>
  readonly resumeSession: (request: { readonly matterRef: string, readonly workspaceRoot: string }) => Promise<Response>
  /** C14 (ADR-0546 B3): rename one matter's bound session — a metadata write; the durable
   *  `session/title` event the base writes is the single title fact. */
  readonly renameSession: (request: { readonly matterRef: string, readonly title: string }) => Promise<Response>
  /** Ticket 020/047: save one patch of the NINE display preferences (ADR-0440 added `style`). */
  readonly savePreferences: (request: Partial<DisplayPreferenceValues>) => Promise<Response>
  /** ADR-0441 / B6 + E2E-12: save, update, delete, or start a run of a Playbook. */
  readonly savePlaybook: (request: unknown) => Promise<Response>
  readonly updatePlaybook: (request: unknown) => Promise<Response>
  readonly deletePlaybook: (request: unknown) => Promise<Response>
  readonly runPlaybook: (request: unknown) => Promise<Response>
  /** ADR-0334: the instance credential surface (`describe` / `set`); values are write-only. */
  readonly credentials: (request: { readonly action: 'describe' | 'set' | 'unset', readonly name: string, readonly value?: string }) => Promise<Response>
  /** ADR-0339: the saved-model-routes surface (`list` / `save-route` / `remove-route` / `test-connection`). */
  readonly modelRoutes: (request: {
    readonly action: 'list' | 'save-route' | 'remove-route' | 'test-connection' | 'test-draft' | 'catalog' | 'set-default' | 'providers' | 'save-provider-models'
    readonly route?: string
    readonly profile?: unknown
    readonly expectedRevision?: number
    readonly provider?: string
    readonly model?: string
    readonly reasoningEffort?: string
    readonly modelIds?: readonly string[]
    readonly api?: 'openai-completions' | 'openai-responses' | 'anthropic-messages'
    readonly baseURL?: string
    readonly apiKey?: string
  }) => Promise<Response>
  /** Ticket 006: edit or remove one still-pending item (a consumed one is frozen). */
  readonly updatePendingInput: (request: { readonly action: 'edit', readonly itemId: string, readonly text: string } | { readonly action: 'remove', readonly itemId: string }) => Promise<Response>
  /** Ticket 014: pick (candidate only), upload the sealed version, or cancel/remove one item. */
  readonly pickAttachments: () => Promise<Response>
  readonly uploadAttachment: (request: { readonly itemId: string, readonly matterRef: string, readonly workspaceRoot: string }) => Promise<Response>
  readonly cancelAttachment: (request: { readonly itemId: string }) => Promise<Response>
  /** Composer drop/paste adopt: renderer bytes become run-local candidates through open/chunk/abort. */
  readonly adoptAttachment: (request: AttachmentAdoptRequest) => Promise<Response>
  /** T7: the 资料 rail's thumbnail read — the sealed image bytes of one run-local item, or the
   *  store's own named refusal. Device-local like the diagnostics export; a renderer never gets
   *  the machine path. */
  readonly attachmentThumbnail: (request: { readonly itemId: string }) => Promise<Response>
  /** Ticket 015: observe the session's file changes (clues → stat-confirmed cards), then the one
   *  side-preview's open / close / same-version retry. */
  readonly observeArtifacts: (request: { readonly matterRef: string, readonly workspaceRoot: string }) => Promise<Response>
  readonly openArtifact: (request: { readonly artifactId: string }) => Promise<Response>
  readonly closeArtifact: () => Promise<Response>
  readonly retryArtifact: () => Promise<Response>
  /** Ticket 021: one read-only query over local matters and the base's session search. */
  readonly search: (request: { readonly query: string }) => Promise<Response>
  /** Ticket 024: side-chat create / send / read, and the explicit carry-back to the main chat. */
  readonly createSideChat: (request: { readonly matterRef: string }) => Promise<Response>
  readonly sendSideChat: (request: { readonly sideChatId: string, readonly text: string }) => Promise<Response>
  readonly readSideChat: (request: { readonly sideChatId: string }) => Promise<Response>
  readonly returnSideChat: (request: { readonly sideChatId: string, readonly text: string }) => Promise<Response>
  /** Ticket 027: the edit-draft family — create / update / diff / prepare-writeback / writeback. */
  readonly prepareEditDraftCreate: (request: { readonly referenceId: string, readonly matterRef: string }) => Promise<ProjectionReadValue>
  readonly updateEditDraft: (request: { readonly draftId: string, readonly proposedText: string }) => Promise<Response>
  readonly diffEditDraft: (request: { readonly draftId: string }) => Promise<Response>
  readonly prepareEditDraftWriteback: (request: { readonly draftId: string }) => Promise<Response>
  readonly writebackEditDraft: (request: { readonly draftId: string, readonly confirmationId?: string, readonly action?: 'undo' }) => Promise<Response>
  /** T-W3-04: the isolated spreadsheet review. The local runner admits open/read/discard; confirm
   *  is the one protected-effect write and runs the session-core precheck in composition. */
  readonly excelDiffReview: (request: ExcelDiffLocalRequest) => Promise<Response>
  readonly confirmExcelDiff: (request: ExcelDiffConfirmRequest) => Promise<Response>
  /** Ticket 029: matter administration — one archive, one restore, one batch, one rename. */
  readonly archiveMatter: (request: { readonly matterRef: string, readonly ground: 'completed' | 'stopped' }) => Promise<Response>
  readonly restoreMatter: (request: { readonly matterRef: string }) => Promise<Response>
  readonly batchMatters: (request: { readonly operation: MatterBatchOperation, readonly targets: readonly string[], readonly ground?: 'completed' | 'stopped' }) => Promise<Response>
  readonly renameMatter: (request: { readonly matterRef: string, readonly title: string }) => Promise<Response>
  /** Ticket 049: task groups — the four named commands (organization only; no membership route
   *  may touch a matter fact, a scope or a permission). */
  /** Ticket 031: one bounded read of a workspace run-log page (never conversation sync). */
  readonly readRunLog: (request: { readonly workspaceRoot: string, readonly path: string, readonly fromLine?: number, readonly expectVersion?: string, readonly expectBytes?: number }) => Promise<Response>
  /** ADR-0297: the read-only attempt-status reconciliation entry (matter-scoped, no input). */
  readonly sessionAttemptStatus: () => Promise<Response>
  /** ADR-0298: the live session stream (SSE) over the bounded follow seam. */
  readonly sessionStream: () => Promise<Response>
  /** CUX-14: post-turn model-generated follow-up suggestions (bounded, cached, opt-in). */
  readonly sessionSuggestions: (request: SessionSuggestionsRequest) => Promise<Response>
  /** Ticket 008: edit/remove one still-pending queue occurrence (`queue-item-not-found` honest). */
  readonly updateQueueItem: (request: { readonly action: 'edit', readonly itemId: string, readonly text: string } | { readonly action: 'remove', readonly itemId: string }) => Promise<Response>
  /** Ticket 009: cold history — the runs list and one run's on-demand detail (page reads only). */
  readonly sessionHistoryList: (request: { readonly beforeSeq?: number }) => Promise<Response>
  readonly sessionHistoryDetail: (request: { readonly runSeq: number }) => Promise<Response>
  /** A10: the active matter's session subagent children (rides session/history's admission). */
  readonly sessionSubRuns: () => Promise<Response>
  /** Ticket 034: answer one live clarification (the read rides the state poll). */
  readonly sessionClarificationAnswer: (request: { readonly matterRef: string, readonly requestId: string, readonly answers: readonly unknown[] }) => Promise<Response>
  /** Ticket 035: read the message anchors / locate one run's message (pure history reads). */
  readonly sessionAnchorsRead: (request: { readonly action: 'read' }) => Promise<Response>
  readonly sessionAnchorLocate: (request: { readonly action: 'locate', readonly runSeq: number }) => Promise<Response>
  /** Ticket 038 / MKB-08: select / clear one skill, plugin, or persistent knowledge reference. */
  readonly inputSelectionsSelect: (request: { readonly action: 'select', readonly kind: InputSelectionKind, readonly ref: string }) => Promise<Response>
  readonly inputSelectionsClear: (request: { readonly action: 'clear', readonly kind: InputSelectionKind, readonly ref?: string }) => Promise<Response>
  /** Ticket 036: save an edit version / resend it through the session entry / verify one version. */
  readonly sessionEditsSave: (request: { readonly action: 'save', readonly messageRef: string, readonly text: string }) => Promise<Response>
  readonly sessionEditsResend: (request: { readonly action: 'resend', readonly editId: string, readonly workspaceRoot?: string }) => Promise<Response>
  readonly sessionEditsVerify: (request: { readonly action: 'verify', readonly editId: string }) => Promise<Response>
  /** A2-5: flag / unflag one transcript message for the active matter (local annotation store). */
  readonly sessionMessageFlagSet: (request: { readonly action: 'flag' | 'unflag', readonly kind: 'user-message' | 'assistant-reply', readonly ref: string }) => Promise<Response>
  /** Ticket 039: switch the plan/goal mode (one named request; state rides the poll; no default write). */
  readonly sessionPlanModeSwitch: (request: { readonly active: boolean }) => Promise<Response>
  /** Ticket 048: submit one feedback (text + structured diagnostics only) / verify one receipt. */
  readonly feedbackSubmit: (request: { readonly action: 'submit', readonly text: string, readonly code?: string, readonly stage?: string, readonly correlation?: string }) => Promise<Response>
  readonly feedbackVerify: (request: { readonly action: 'verify', readonly requestId: string }) => Promise<Response>
  /** Ticket 043: page one terminal's bounded scrollback (read-only; a run observation). */
  readonly terminalRead: (request: { readonly terminalId: string, readonly offset?: number, readonly lines?: number }) => Promise<Response>
  /** Ticket T3: page one job's bounded output ring (read-only; a run observation). */
  readonly jobRead: (request: { readonly jobId: string, readonly offset?: number }) => Promise<Response>
  /** Ticket T4: the two schedule management writes (create binds to the admitted matter's
   *  session; delete removes a listed row). T15: create may declare `executorRef`
   *  (`'default'` or a preset id) — absent keeps the plain 回投 reminder. */
  readonly scheduleWrite: (request: {
    readonly action: 'create'
    readonly matterRef: string
    readonly title: string
    readonly prompt: string
    readonly executorRef?: string
    readonly after_seconds?: number
    readonly at?: string | { readonly date: string, readonly time: string, readonly time_zone: string }
    readonly every_seconds?: number
    readonly daily?: { readonly time: string, readonly time_zone: string }
    readonly weekly?: { readonly time: string, readonly time_zone: string, readonly weekdays: readonly number[] }
    readonly cron?: { readonly expression: string, readonly time_zone: string }
  } | {
    readonly action: 'delete'
    readonly matterRef: string
    readonly sessionId: string
    readonly id: string
  }) => Promise<Response>
  /** Ticket 041: answer one live approval wait (the read rides the state poll). */
  readonly sessionApprovalAnswer: (request: ApprovalAnswerRequest) => Promise<Response>
  /** Ticket 041: withdraw one live approval wait (aborts the asker's own signal). */
  readonly sessionApprovalWithdraw: (request: { readonly matterRef: string, readonly requestId: string }) => Promise<Response>
  /** B03: revoke one recorded approval grant — a device-local ledger write behind the
   *  local-system admission family, not a session effect. */
  readonly approvalGrantRevoke: (request: ApprovalGrantRevokeRequest) => Promise<Response>
  /** Ticket 032: the plan deliverable + its two-stage step dispatch. */
  readonly createPlan: (request: { readonly matterRef: string, readonly title: string, readonly steps: readonly string[] }) => Promise<Response>
  readonly acceptPlan: (request: { readonly planId: string }) => Promise<Response>
  readonly updatePlan: (request: { readonly planId: string, readonly title: string, readonly steps: readonly string[] }) => Promise<Response>
  readonly preparePlanStep: (request: { readonly planId: string, readonly stepNo: number }) => Promise<Response>
  readonly executePlanStep: (request: { readonly planId: string, readonly stepNo: number, readonly confirmationId?: string }) => Promise<Response>
  /** Ticket 033: the controlled external-link entry + BC-11 companion WebContentsView actions. */
  readonly openExternalLink: (request: ExternalLinkRouteRequest) => Promise<Response>
  /** SAGE-W4-01: device-local store registry behind local-system admission. */
  readonly commerceStores: (request: CommerceStoresRequest) => Promise<Response>
  /** SAGE-W4-04: metadata-only Downloads scan, full projection-read admission. */
  readonly matterIntakeScan: () => Promise<Response>
  /** SAGE-W4-03/04: matter-scoped archive/import write behind session-core precheck. */
  readonly matterIntakeWrite: (request: MatterIntakeWriteRequest) => Promise<Response>
  /** Ticket 033: move the SAME loaded preview between panel and full view (no reload). */
  readonly fullscreenArtifact: (request: { readonly on: boolean }) => Promise<Response>
  /** Ticket 044: open/close the separate preview window (the same loaded version, explicit only). */
  readonly artifactWindowOpen: () => Promise<Response>
  readonly artifactWindowClose: () => Promise<Response>
  /** The business dispatch; ticket 025 added the one-time credential the gate consumes. */
  readonly dispatch: (intent: SageDispatchIntent, confirmationId?: string) => Promise<Response>
  readonly login: (mode?: 'local-byok' | 'trial') => Promise<Response>
  readonly logout: () => Promise<Response>
}

export interface ServiceDeps {
  readonly callerBinding: CallerBinding | null
  readonly providers: ServiceProviders
  /** BR-71/78: one device-level availability answer for business routes. Absent means no gate. */
  readonly businessAvailability?: () => { readonly available: true } | { readonly available: false; readonly code: string }
  /** TKT-F2-03: persistent + in-flight `x-sage-client-request-id` idempotency deduplication ledger. */
  readonly sessionSendIdempotency?: import('./session-send-idempotency.js').SessionSendIdempotencyLedger
}

/** Domain wire types shared by main stores and renderer directories — single home
 *  (sage-product-boundary forbids the same exported type name in two files). */
export type BillingUnit = 'flow-run' | 'review-report' | 'outcome-evaluation' | 'playbook-run'

export const BILLING_UNIT_LABELS: Readonly<Record<BillingUnit, string>> = {
  'flow-run': '专家流程运行',
  'review-report': '审核报告',
  'outcome-evaluation': '成果评估',
  'playbook-run': '自动化剧本运行',
}

export interface BillingPriceBookUnit {
  readonly unit: BillingUnit
  readonly unitPrice: number
}

export interface BillingPriceBook {
  readonly currency: string
  readonly units: readonly BillingPriceBookUnit[]
}

export interface BillingBreakdownLine {
  readonly unit: BillingUnit
  readonly label: string
  readonly count: number
  readonly unitPrice: number
  readonly amount: number
}

export type GraphEntityType = 'market' | 'competitor' | 'regulation' | 'product' | 'channel' | 'matter'
export type GraphEntityStatus = 'current' | 'superseded'
export type GraphEdgeKind = 'belongs-to' | 'requires' | 'plans-enter' | 'channel' | 'references'
export type GraphComputedEdgeKind = 'collaborates' | 'handoff' | 'executed-collaborates' | 'executed-handoff'

export type InboxChannelType = 'feishu' | 'wecom' | 'dingtalk' | 'telegram'
/** A13: how a channel's messages are ingested — `file` reads the local drop directory;
 *  `platform` waits for an approved Feishu/WeCom adapter. One declaration, imported by
 *  main and the renderer. */
export type InboxChannelSource = 'file' | 'platform'
export type InboxChannelStatus = 'active' | 'paused' | 'error'

export type MemoryCategory = 'about-me' | 'recent-projects' | 'lessons'

/** The three-group taxonomy label — one home for the pane and the recall prompt line. */
export const MEMORY_CATEGORY_LABELS: Readonly<Record<MemoryCategory, string>> = {
  'about-me': '关于我',
  'recent-projects': '近期项目',
  lessons: '经验教训',
}

export interface MemorySource {
  readonly kind: string
  readonly refId: string
  readonly label: string
}

/** T-W4-02-WIRE: the Store action grammar stays in its own contract module; renderer code may
 *  import the type here because `appservice/contracts` is an admitted renderer dependency. */
export type { CloudCommerceAction } from './cloud-commerce-contracts.js'
