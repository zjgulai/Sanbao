/** T-W3-04: renderer callers for the isolated spreadsheet review.
 *
 * The renderer never computes a diff and never holds an absolute path. Every call names a matter
 * + workspace-relative path (or an artifact id) and main answers with the engine's exact facts.
 */
import type {
  ExcelCanonicalResult,
  ExcelDiffDiscardOutcome,
  ExcelDiffOpenOutcome,
  ExcelDiffReadOutcome,
  ExcelDiffReviewView,
  ExcelDiffSnapshotDiffOutcome,
  ExcelDiffSnapshotsOutcome,
  ExcelDiffWriteOutcome,
  ExcelRollbackOutcome,
  ExcelSnapshotRowDiff,
  ExcelWorkbookPreviewCell,
  ExcelWorkbookPreviewOutcome,
  ExcelWorkbookPreviewRow,
  ExcelWorkbookPreviewSheet,
  ExcelWorkbookPreviewView,
  ExcelWritebackSnapshotDiffView,
  ExcelWritebackSnapshotSummary,
} from '../../../../appservice/contracts.js'
import { isRecord } from '../../../../base/record.js'

const EXCEL_DIFF_PATH = '/.sage/excel-diff'
const EXCEL_DIFF_CONFIRM_PATH = '/.sage/excel-diff/confirm'

export type ExcelRollbackActionResult =
  | {
    readonly ok: true
    readonly receiptRef?: string
    readonly restoredSha256?: string
    readonly conflictBackupFileName?: string
  }
  | {
    readonly ok: false
    readonly code?: string
    readonly conflict?: boolean
    readonly expectedAfterSha256?: string
    readonly currentDiskSha256?: string | null
  }

function isReview(value: unknown): value is ExcelDiffReviewView {
  return isRecord(value)
    && typeof value.reviewId === 'string'
    && typeof value.matterRef === 'string'
    && typeof value.fileName === 'string'
    && typeof value.path === 'string'
    && typeof value.originalSha256 === 'string'
    && typeof value.draftSha256 === 'string'
    && typeof value.originalBytes === 'number'
    && typeof value.draftBytes === 'number'
    && typeof value.preparedAt === 'string'
    && Array.isArray(value.changes)
    && isRecord(value.changeCounts)
    && Array.isArray(value.redlines)
    && typeof value.truncated === 'boolean'
}

async function postJson(path: string, body: unknown): Promise<unknown> {
  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
    })
    if (!response.ok) return null
    return await response.json()
  } catch {
    return null
  }
}

function refused(code: string): { readonly state: 'refused', readonly code: string } {
  return { state: 'refused', code }
}

function parseOpen(value: unknown): ExcelDiffOpenOutcome {
  if (!isRecord(value)) return refused('excel-diff-request-failed')
  if (value.state === 'opened' && isReview(value.review)) return { state: 'opened', review: value.review }
  if (value.state === 'unsupported' && typeof value.code === 'string'
    && (value.side === 'original' || value.side === 'draft')) {
    return { state: 'unsupported', code: value.code, side: value.side }
  }
  if (value.state === 'refused' && typeof value.code === 'string') return refused(value.code)
  return refused('excel-diff-request-failed')
}

export async function openDesktopExcelDiff(request: {
  readonly matterRef: string
  readonly path: string
}): Promise<ExcelDiffOpenOutcome> {
  return parseOpen(await postJson(EXCEL_DIFF_PATH, { action: 'open', matterRef: request.matterRef, path: request.path }))
}

export async function openDesktopExcelDiffForArtifact(artifactId: string): Promise<ExcelDiffOpenOutcome> {
  return parseOpen(await postJson(EXCEL_DIFF_PATH, { action: 'open-artifact', artifactId }))
}

export async function readDesktopExcelDiff(reviewId: string): Promise<ExcelDiffReadOutcome> {
  const value = await postJson(EXCEL_DIFF_PATH, { action: 'read', reviewId })
  if (isRecord(value) && value.state === 'read' && isReview(value.review)) return { state: 'read', review: value.review }
  if (isRecord(value) && value.state === 'refused' && typeof value.code === 'string') return refused(value.code)
  return refused('excel-diff-request-failed')
}

export async function discardDesktopExcelDiff(reviewId: string): Promise<ExcelDiffDiscardOutcome> {
  const value = await postJson(EXCEL_DIFF_PATH, { action: 'discard', reviewId })
  if (isRecord(value) && value.state === 'discarded') return { state: 'discarded' }
  if (isRecord(value) && value.state === 'refused' && typeof value.code === 'string') return refused(value.code)
  return refused('excel-diff-request-failed')
}

function parseCanonical(value: unknown): { readonly canonical?: ExcelCanonicalResult } {
  const kind = isRecord(value) ? value.kind : undefined
  return kind === 'appended' || kind === 'replayed' || kind === 'pending' || kind === 'blocked'
    ? { canonical: { kind } } : {}
}

export async function confirmDesktopExcelDiff(reviewId: string): Promise<ExcelDiffWriteOutcome> {
  const value = await postJson(EXCEL_DIFF_CONFIRM_PATH, { reviewId })
  if (isRecord(value) && value.state === 'written'
    && typeof value.receiptRef === 'string'
    && typeof value.draftSha256 === 'string'
    && typeof value.writtenAt === 'string'
    && (value.ledger === 'recorded' || value.ledger === 'unavailable')) {
    return {
      state: 'written',
      receiptRef: value.receiptRef,
      ...(value.revisionId === null || typeof value.revisionId === 'string' ? { revisionId: value.revisionId } : {}),
      draftSha256: value.draftSha256,
      writtenAt: value.writtenAt,
      ledger: value.ledger,
      ...parseCanonical(value.canonical),
    }
  }
  if (isRecord(value) && value.state === 'refused' && typeof value.code === 'string') return refused(value.code)
  return refused('excel-diff-request-failed')
}

function parseSnapshotSummary(item: unknown): ExcelWritebackSnapshotSummary | null {
  if (!isRecord(item)) return null
  if (typeof item.snapshotId !== 'string' || typeof item.path !== 'string' || typeof item.createdAt !== 'string') return null
  if (typeof item.beforeSha256 !== 'string' || typeof item.afterSha256 !== 'string') return null
  if (typeof item.changedCellsCount !== 'number' || typeof item.diskConflict !== 'boolean') return null
  if (item.undoState !== 'available' && item.undoState !== 'restored') return null
  return {
    snapshotId: item.snapshotId,
    reviewId: typeof item.reviewId === 'string' ? item.reviewId : item.snapshotId,
    matterRef: typeof item.matterRef === 'string' ? item.matterRef : '',
    path: item.path,
    createdAt: item.createdAt,
    writtenAt: typeof item.writtenAt === 'string' ? item.writtenAt : item.createdAt,
    beforeSha256: item.beforeSha256,
    afterSha256: item.afterSha256,
    originalSha256: typeof item.originalSha256 === 'string' ? item.originalSha256 : item.beforeSha256,
    draftSha256: typeof item.draftSha256 === 'string' ? item.draftSha256 : item.afterSha256,
    currentDiskSha256: item.currentDiskSha256 === null || typeof item.currentDiskSha256 === 'string' ? item.currentDiskSha256 : null,
    beforeBytes: typeof item.beforeBytes === 'number' ? item.beforeBytes : 0,
    afterBytes: typeof item.afterBytes === 'number' ? item.afterBytes : 0,
    changedCellsCount: item.changedCellsCount,
    diskConflict: item.diskConflict,
    undoState: item.undoState,
    restoredAt: typeof item.restoredAt === 'string' ? item.restoredAt : null,
    diffLines: Array.isArray(item.diffLines) ? item.diffLines.filter((l): l is string => typeof l === 'string') : [],
  }
}

export async function listDesktopExcelWritebackSnapshots(request: {
  readonly workspaceId?: string
  readonly matterRef?: string
  readonly path?: string
} = {}): Promise<ExcelDiffSnapshotsOutcome> {
  const value = await postJson(EXCEL_DIFF_PATH, {
    action: 'read',
    mode: 'list-snapshots',
    ...(request.workspaceId === undefined ? {} : { workspaceId: request.workspaceId }),
    ...(request.matterRef === undefined ? {} : { matterRef: request.matterRef }),
    ...(request.path === undefined ? {} : { path: request.path }),
  })
  if (isRecord(value) && value.state === 'snapshots-listed' && Array.isArray(value.snapshots)) {
    const snapshots = value.snapshots.map(parseSnapshotSummary).filter((s): s is ExcelWritebackSnapshotSummary => s !== null)
    if (snapshots.length === value.snapshots.length) return { state: 'snapshots-listed', snapshots }
  }
  if (isRecord(value) && value.state === 'refused' && typeof value.code === 'string') return refused(value.code)
  return refused('excel-diff-request-failed')
}

export async function readDesktopExcelSnapshotDiff(request: {
  readonly snapshotId: string
  readonly workspaceId?: string
  readonly matterRef?: string
}): Promise<ExcelDiffSnapshotDiffOutcome> {
  const value = await postJson(EXCEL_DIFF_PATH, {
    action: 'read',
    mode: 'snapshot-diff',
    snapshotId: request.snapshotId,
    ...(request.workspaceId === undefined ? {} : { workspaceId: request.workspaceId }),
    ...(request.matterRef === undefined ? {} : { matterRef: request.matterRef }),
  })
  if (isRecord(value) && value.state === 'snapshot-diff' && isRecord(value.diff)) {
    const d = value.diff
    if (
      typeof d.snapshotId === 'string'
      && typeof d.path === 'string'
      && typeof d.beforeSha256 === 'string'
      && typeof d.afterSha256 === 'string'
      && typeof d.diskConflict === 'boolean'
      && typeof d.changedCellsCount === 'number'
      && Array.isArray(d.changes)
      && Array.isArray(d.rows)
      && Array.isArray(d.diffLines)
    ) {
      const diff: ExcelWritebackSnapshotDiffView = {
        snapshotId: d.snapshotId,
        reviewId: typeof d.reviewId === 'string' ? d.reviewId : d.snapshotId,
        matterRef: typeof d.matterRef === 'string' ? d.matterRef : '',
        path: d.path,
        createdAt: typeof d.createdAt === 'string' ? d.createdAt : '',
        beforeSha256: d.beforeSha256,
        afterSha256: d.afterSha256,
        currentDiskSha256: d.currentDiskSha256 === null || typeof d.currentDiskSha256 === 'string' ? d.currentDiskSha256 : null,
        diskConflict: d.diskConflict,
        undoState: d.undoState === 'restored' ? 'restored' : 'available',
        changedCellsCount: d.changedCellsCount,
        changes: d.changes as ExcelWritebackSnapshotDiffView['changes'],
        rows: d.rows as readonly ExcelSnapshotRowDiff[],
        diffLines: d.diffLines.filter((l): l is string => typeof l === 'string'),
        truncated: d.truncated === true,
      }
      return { state: 'snapshot-diff', diff }
    }
  }
  if (isRecord(value) && value.state === 'refused' && typeof value.code === 'string') return refused(value.code)
  return refused('excel-diff-request-failed')
}

export async function previewDesktopExcelWorkbook(request: {
  readonly path: string
  readonly workspaceId?: string
  readonly matterRef?: string
}): Promise<ExcelWorkbookPreviewOutcome> {
  const value = await postJson(EXCEL_DIFF_PATH, {
    action: 'read',
    mode: 'preview-workbook',
    path: request.path,
    ...(request.workspaceId === undefined ? {} : { workspaceId: request.workspaceId }),
    ...(request.matterRef === undefined ? {} : { matterRef: request.matterRef }),
  })
  if (isRecord(value) && value.state === 'workbook-preview' && isRecord(value.workbook)) {
    const wb = value.workbook
    if (
      typeof wb.path === 'string'
      && typeof wb.fileName === 'string'
      && typeof wb.sha256 === 'string'
      && typeof wb.bytes === 'number'
      && Array.isArray(wb.sheets)
    ) {
      const sheets: ExcelWorkbookPreviewSheet[] = wb.sheets
        .filter((s): s is Record<string, unknown> => isRecord(s) && typeof s.name === 'string' && Array.isArray(s.columns) && Array.isArray(s.rows))
        .map((s) => ({
          name: s.name as string,
          columns: (s.columns as unknown[]).filter((c): c is string => typeof c === 'string'),
          rows: (s.rows as unknown[])
            .filter((r): r is Record<string, unknown> => isRecord(r) && typeof r.rowNumber === 'number' && isRecord(r.cells))
            .map((r): ExcelWorkbookPreviewRow => {
              const cells: Record<string, ExcelWorkbookPreviewCell> = {}
              for (const [col, cell] of Object.entries(r.cells as Record<string, unknown>)) {
                if (isRecord(cell) && typeof cell.value === 'string') {
                  cells[col] = { value: cell.value, formula: typeof cell.formula === 'string' ? cell.formula : null }
                }
              }
              return { rowNumber: r.rowNumber as number, cells }
            }),
          truncated: s.truncated === true,
        }))
      const workbook: ExcelWorkbookPreviewView = {
        path: wb.path,
        fileName: wb.fileName,
        sha256: wb.sha256,
        bytes: wb.bytes,
        sheets,
      }
      return { state: 'workbook-preview', workbook }
    }
  }
  if (isRecord(value) && value.state === 'unsupported' && typeof value.code === 'string') {
    return { state: 'unsupported', code: value.code, side: 'original' }
  }
  if (isRecord(value) && value.state === 'refused' && typeof value.code === 'string') return refused(value.code)
  return refused('excel-diff-request-failed')
}

export async function rollbackDesktopExcelSnapshot(request: {
  readonly snapshotId: string
  readonly forceOverwriteConflict?: boolean
  readonly workspaceId?: string
  readonly matterRef?: string
}): Promise<ExcelRollbackOutcome> {
  const value = await postJson(EXCEL_DIFF_CONFIRM_PATH, {
    action: 'rollback',
    snapshotId: request.snapshotId,
    ...(request.forceOverwriteConflict === undefined ? {} : { forceOverwriteConflict: request.forceOverwriteConflict }),
    ...(request.workspaceId === undefined ? {} : { workspaceId: request.workspaceId }),
    ...(request.matterRef === undefined ? {} : { matterRef: request.matterRef }),
  })
  if (
    isRecord(value)
    && value.state === 'undone'
    && typeof value.receiptRef === 'string'
    && typeof value.restoredAt === 'string'
  ) {
    const snapshotId = typeof value.snapshotId === 'string' ? value.snapshotId : request.snapshotId
    return {
      state: 'undone',
      reviewId: typeof value.reviewId === 'string' ? value.reviewId : snapshotId,
      snapshotId,
      path: typeof value.path === 'string' ? value.path : '',
      restoredSha256: typeof value.restoredSha256 === 'string' ? value.restoredSha256 : '',
      receiptRef: value.receiptRef,
      restoredAt: value.restoredAt,
      ...(value.ledger === 'recorded' || value.ledger === 'unavailable' ? { ledger: value.ledger } : {}),
      ...parseCanonical(value.canonical),
      ...(typeof value.conflictBackupFileName === 'string' ? { conflictBackupFileName: value.conflictBackupFileName } : {}),
    }
  }
  if (
    isRecord(value)
    && value.state === 'conflict'
    && value.code === 'excel-rollback-target-modified'
    && typeof value.expectedAfterSha256 === 'string'
  ) {
    return {
      state: 'conflict',
      code: 'excel-rollback-target-modified',
      snapshotId: typeof value.snapshotId === 'string' ? value.snapshotId : request.snapshotId,
      path: typeof value.path === 'string' ? value.path : '',
      expectedAfterSha256: value.expectedAfterSha256,
      currentDiskSha256: value.currentDiskSha256 === null || typeof value.currentDiskSha256 === 'string'
        ? value.currentDiskSha256
        : null,
    }
  }
  if (isRecord(value) && value.state === 'refused' && typeof value.code === 'string') return refused(value.code)
  return refused('excel-diff-request-failed')
}
