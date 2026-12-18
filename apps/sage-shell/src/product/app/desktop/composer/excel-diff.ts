/** T-W3-04: renderer callers for the isolated spreadsheet review.
 *
 * The renderer never computes a diff and never holds an absolute path. Every call names a matter
 * + workspace-relative path (or an artifact id) and main answers with the engine's exact facts.
 */
import type {
  ExcelDiffConfirmOutcome,
  ExcelDiffDiscardOutcome,
  ExcelDiffOpenOutcome,
  ExcelDiffReadOutcome,
  ExcelDiffReviewView,
} from '../../../../appservice/contracts.js'
import { isRecord } from '../../../../base/record.js'

const EXCEL_DIFF_PATH = '/.sage/excel-diff'
const EXCEL_DIFF_CONFIRM_PATH = '/.sage/excel-diff/confirm'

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

export async function confirmDesktopExcelDiff(reviewId: string): Promise<ExcelDiffConfirmOutcome> {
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
    }
  }
  if (isRecord(value) && value.state === 'refused' && typeof value.code === 'string') return refused(value.code)
  return refused('excel-diff-request-failed')
}
