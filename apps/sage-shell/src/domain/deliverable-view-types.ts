/**
 * Wave WF-8B: Pure TypeScript contracts for normalized `sage.deliverable_view.v1` deliverables.
 * Zero runtime constants or functions (0 B in renderer bundle).
 */

export type DeliverableTone = 'success' | 'warning' | 'danger' | 'neutral'

export type DeliverableChartType = 'bar' | 'waterfall' | 'line' | 'quadrant' | 'stacked_bar'

export interface DeliverableVerdictBannerBlock {
  readonly blockId: string
  readonly blockType: 'verdict_banner'
  readonly title: string
  readonly verdict: string
  readonly headline: string
  readonly tone: DeliverableTone
  readonly severity?: string
  readonly badges: readonly string[]
  readonly indeterminate?: boolean
  readonly missingFields?: readonly string[]
  readonly nonEquivalenceBanner?: string
}

export interface DeliverableKpiItem {
  readonly kpiId: string
  readonly label: string
  readonly state: 'value' | 'missing'
  readonly value: string | null
  readonly unit?: string
  readonly delta?: string
  readonly formatKind?: string
  readonly provenanceKind?: string
}

export interface DeliverableKpiStripBlock {
  readonly blockId: string
  readonly blockType: 'kpi_strip'
  readonly title: string
  readonly items: readonly DeliverableKpiItem[]
}

export interface DeliverableTableColumn {
  readonly key: string
  readonly label: string
  readonly align?: 'left' | 'right'
  readonly numeric?: boolean
  readonly format?: 'text' | 'number' | 'percent' | 'currency'
  readonly unit?: string
}

export type DeliverableTableCell = string | number | null

export interface DeliverableDataTableBlock {
  readonly blockId: string
  readonly blockType: 'data_table'
  readonly title: string
  readonly emptyText?: string
  readonly columns: readonly DeliverableTableColumn[]
  readonly rows: readonly Readonly<Record<string, DeliverableTableCell>>[]
}

export interface DeliverableChartSegment {
  readonly key: string
  readonly label: string
  readonly value: number
}

export interface DeliverableChartPoint {
  readonly label: string
  readonly value: number
  readonly x?: number
  readonly y?: number
  readonly kind?: 'start' | 'delta' | 'total'
  readonly note?: string
  readonly segments?: readonly DeliverableChartSegment[]
}

export interface DeliverableChartSpecBlock {
  readonly blockId: string
  readonly blockType: 'chart_spec'
  readonly title: string
  readonly chartType: DeliverableChartType
  readonly unit?: string
  readonly xLabel?: string
  readonly yLabel?: string
  readonly seriesKeys?: readonly { readonly key: string; readonly label: string }[]
  readonly points: readonly DeliverableChartPoint[]
}

export interface DeliverableActionItem {
  readonly id: string
  readonly priority?: string
  readonly summary: string
  readonly ownerRole?: string
  readonly impact?: string
  readonly suggestPrompt?: string
}

export interface DeliverableActionBoardBlock {
  readonly blockId: string
  readonly blockType: 'action_board'
  readonly title: string
  readonly mode: 'readonly'
  readonly items: readonly DeliverableActionItem[]
}

export interface DeliverableDiffHunk {
  readonly label: string
  readonly left: string
  readonly right: string
  readonly delta?: string
}

export interface DeliverableDiffPanelBlock {
  readonly blockId: string
  readonly blockType: 'diff_panel'
  readonly title: string
  readonly leftLabel?: string
  readonly rightLabel?: string
  readonly hunks: readonly DeliverableDiffHunk[]
}

export interface DeliverableEvidenceSource {
  readonly label: string
  readonly url?: string
}

export interface DeliverableEvidencePassportBlock {
  readonly blockId: string
  readonly blockType: 'evidence_passport'
  readonly title: string
  readonly dismissible: false
  readonly verifiedFacts: readonly string[]
  readonly assumptionsAndBoundaries: readonly string[]
  readonly missingDataNotes: readonly string[]
  readonly sampleSize?: string
  readonly periodWindow?: string
  readonly methodology?: string
  readonly dataCompleteness?: string
  readonly abstentionBoundaries?: string
  readonly contentDigest?: string
  readonly nonEquivalenceStatement: string
  readonly sources: readonly DeliverableEvidenceSource[]
}

export interface DeliverableFileDownloadItem {
  readonly id: string
  readonly label: string
  readonly filename: string
  readonly format: string
  readonly kind?: string
  readonly filePath?: string
  readonly url?: string
  readonly sizeLabel?: string
}

export interface DeliverableFileDownloadsBlock {
  readonly blockId: string
  readonly blockType: 'file_downloads'
  readonly title: string
  readonly items: readonly DeliverableFileDownloadItem[]
}

export type DeliverableViewBlockV1 =
  | DeliverableVerdictBannerBlock
  | DeliverableKpiStripBlock
  | DeliverableDataTableBlock
  | DeliverableChartSpecBlock
  | DeliverableActionBoardBlock
  | DeliverableDiffPanelBlock
  | DeliverableEvidencePassportBlock
  | DeliverableFileDownloadsBlock

export interface DeliverableViewNormalizedV1 {
  readonly schema: 'sage.deliverable_view.v1'
  readonly workflowSlug?: string
  readonly title: string
  readonly summary?: string
  readonly verdict?: string
  readonly tone: DeliverableTone
  readonly actionCeiling: 'WR-L0' | 'WR-L1'
  readonly externalWriteAuthorized: false
  readonly autoCreateMatterAllowed: false
  readonly indeterminate: boolean
  readonly missingFields: readonly string[]
  readonly nonEquivalenceNotice: string
  readonly blocks: readonly DeliverableViewBlockV1[]
}
