/** T-W3-04: the cell-level Excel diff engine and its one atomic writeback.
 *
 * The engine owns four facts the review surface must not guess:
 *  1. the diff is computed from the two workbooks' own cells (value + formula), never from a
 *     filename or a row of text;
 *  2. the financial red-line rows are evaluated from the draft's labelled values, and an absent
 *     label is `not-evaluated`, never a pass;
 *  3. a prepared review is bound to the exact SHA-256 of the draft and the original it read;
 *  4. confirmation re-validates both hashes and writes through `assertSafePath` + one `0600`
 *     atomic replace, then appends one ledger line. Before confirmation the original file is
 *     only ever read.
 *
 * The archive/desktop layer supplies the trusted workspace root; this module never accepts an
 * absolute path from the renderer and never resolves a path outside that root.
 */
import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, join } from 'node:path'

import type {
  ExcelCanonicalResult, ExcelCellChange, ExcelCellChangeType, ExcelDiffDiscardOutcome, ExcelDiffOpenOutcome, ExcelDiffReadOutcome,
  ExcelDiffReviewView, ExcelDiffSnapshotDiffOutcome, ExcelDiffSnapshotsOutcome, ExcelDiffWriteOutcome,
  ExcelRedlineRow, ExcelRedlineState, ExcelRollbackOutcome, ExcelSnapshotRowDiff, ExcelWorkbookPreviewCell,
  ExcelWorkbookPreviewOutcome, ExcelWorkbookPreviewRow, ExcelWorkbookPreviewSheet, ExcelWritebackSnapshotSummary,
} from '../../appservice/contracts.js'
import { isRecord } from '../../base/record.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import { openExclusiveLock0600, savePersistedArray, writeAtomicBytes0600, writeAtomicJson0600Fsync } from '../../persistence/atomic-json-store.js'
import type { MatterLifecycleEvents } from '../matter/matter-lifecycle-events.js'
import { createExcelLifecycleLedger, type ExcelLifecycleOperation } from './excel-diff-lifecycle.js'
import { assertSafePath, checkSafePath, PathJailError } from '../security/path-jail.js'
import { patchSpreadsheetBytes, type SpreadsheetPatchOp } from './formula-preserving-patcher.js'
import { colRefToIndex, indexToColRef, normalizeExcelFloatDisplay, readXlsxWorkbook, type XlsxCell, type XlsxSheet } from './ooxml.js'

export { normalizeExcelFloatDisplay }

export type { ExcelRollbackOutcome }

const MAX_SOURCE_BYTES = 32 * 1024 * 1024
const MAX_CHANGES = 2000
const MAX_REDLINE_ROWS = 12
const REVIEW_TTL_MS = 30 * 60 * 1000
/** Review floors for the red-line bar; the bar reports the number it used, so the UI never
 *  implies a business rule the engine did not apply. */
const GROSS_MARGIN_FLOOR = 0.2
const BREAK_EVEN_ROAS_CEILING = 8
const GROSS_MARGIN_LABEL = /毛利率|gross\s*margin/iu
const BREAK_EVEN_LABEL = /保本\s*roas|盈亏平衡\s*roas|break[- ]?even\s*roas/iu

export const sha256OfBytes = (bytes: Buffer): string => `sha256:${createHash('sha256').update(bytes).digest('hex')}`
export const md5OfBytes = (bytes: Buffer): string => createHash('md5').update(bytes).digest('hex')

export interface ExcelDiffPrepareRequest {
  readonly matterRef: string
  readonly workspaceRoot: string
  /** Workspace-relative path of the original workbook. */
  readonly path: string
}

interface PreparedReview {
  readonly reviewId: string
  readonly matterRef: string
  readonly workspaceRoot: string
  readonly originalPath: string
  readonly draftPath: string
  readonly originalSha256: string
  readonly draftSha256: string
  readonly originalBytes: number
  readonly draftBytes: number
  readonly originalIno: number
  readonly originalMtimeMs: number
  readonly expiresAt: number
  readonly view: ExcelDiffReviewView
}

export interface ExcelWritebackSnapshot {
  readonly reviewId: string
  readonly matterRef: string
  readonly path: string
  readonly originalSha256: string
  readonly draftSha256: string
  readonly originalBytes: number
  readonly draftBytes: number
  readonly writtenAt: string
  readonly backupFileName: string
  readonly undoState: 'available' | 'restored'
  readonly restoredAt: string | null
  readonly diffLines: readonly string[]
}

export interface ExcelRollbackOptions {
  readonly admittedMatterRef?: string
  readonly workspaceRoot?: string
  readonly forceOverwriteConflict?: boolean
}

export interface ExcelDiffEngine {
  readonly prepare: (request: ExcelDiffPrepareRequest) => ExcelDiffOpenOutcome
  readonly read: (reviewId: string) => ExcelDiffReadOutcome
  readonly confirm: (reviewId: string, admittedMatterRef?: string) => ExcelDiffWriteOutcome
  readonly discard: (reviewId: string) => ExcelDiffDiscardOutcome
  readonly listSnapshots: (matterRef?: string) => readonly ExcelWritebackSnapshot[]
  readonly listWorkspaceSnapshots: (input?: { readonly workspaceRoot?: string; readonly path?: string; readonly matterRef?: string }) => ExcelDiffSnapshotsOutcome
  readonly readSnapshotDiff: (snapshotId: string, filter?: { readonly workspaceRoot?: string; readonly matterRef?: string }) => ExcelDiffSnapshotDiffOutcome
  readonly previewWorkbook: (input: { readonly workspaceRoot: string; readonly path: string }) => ExcelWorkbookPreviewOutcome
  readonly rollbackWritebackSnapshot: (snapshotId: string, options?: ExcelRollbackOptions) => ExcelRollbackOutcome
  readonly rollback: (reviewId: string, admittedMatterRef?: string) => ExcelRollbackOutcome
  readonly retryLifecycle: (reviewId: string, operation: ExcelLifecycleOperation, admittedMatterRef: string) => ExcelCanonicalResult
  readonly isKnownWorkspaceRoot: (canonicalWorkspaceRoot: string) => boolean
}

export interface ExcelDiffEngineOptions {
  readonly dataRoot: string
  readonly now?: () => string
  readonly ledgerPath?: string
  readonly lifecycle?: MatterLifecycleEvents
  readonly onWritebackSnapshot?: (snapshot: ExcelWritebackSnapshot) => void
}

function safeRelativePath(raw: string): string | null {
  const clean = raw.trim().replaceAll('\\', '/')
  if (clean === '' || clean.length > 512 || clean.includes('\0') || clean.startsWith('/')) return null
  const segments = clean.split('/')
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) return null
  return segments.join('/')
}

/** The draft lives beside its original under the one convention the product can verify:
 *  `report.xlsx` ↔ `report.draft.xlsx`. Case of the extension is normalised, not guessed. */
export function draftPathOf(originalPath: string): string | null {
  return /\.xlsx$/iu.test(originalPath) ? `${originalPath.slice(0, -5)}.draft.xlsx` : null
}

function readBoundedFile(path: string): Buffer | null {
  try {
    const stat = lstatSync(path)
    if (stat.isSymbolicLink() || !stat.isFile() || stat.size > MAX_SOURCE_BYTES) return null
    return readFileSync(path)
  } catch {
    return null
  }
}

type OriginalFdRead =
  | { readonly ok: true; readonly bytes: Buffer; readonly ino: number; readonly mtimeMs: number }
  | { readonly ok: false; readonly code: 'excel-source-symlink' | 'excel-original-unreadable' }

/** Read the original workbook through one `O_NOFOLLOW` descriptor so inode/mtime/sha256 all
 *  describe the exact bytes returned, not a second stat after a path swap. */
function readOriginalWithStat(path: string): OriginalFdRead {
  let fd: number
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  } catch (error) {
    return {
      ok: false,
      code: (error as NodeJS.ErrnoException).code === 'ELOOP' ? 'excel-source-symlink' : 'excel-original-unreadable',
    }
  }
  try {
    const stat = fstatSync(fd)
    if (stat.isSymbolicLink() || !stat.isFile()) {
      return { ok: false, code: stat.isSymbolicLink() ? 'excel-source-symlink' : 'excel-original-unreadable' }
    }
    if (stat.size > MAX_SOURCE_BYTES) return { ok: false, code: 'excel-original-unreadable' }
    const bytes = readFileSync(fd)
    return { ok: true, bytes, ino: stat.ino, mtimeMs: stat.mtimeMs }
  } catch {
    return { ok: false, code: 'excel-original-unreadable' }
  } finally {
    try { closeSync(fd) } catch { /* best-effort */ }
  }
}

const BUSY_ERRNO_CODES = new Set(['EBUSY', 'EACCES', 'EPERM'])

function isFileBusyError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | null | undefined)?.code
  return typeof code === 'string' && BUSY_ERRNO_CODES.has(code)
}

function pathEntryExists(path: string): boolean {
  try {
    lstatSync(path)
    return true
  } catch {
    return false
  }
}

function acquireWritebackLock(
  lockPath: string,
  workspaceRoot: string,
): { readonly ok: true; readonly release: () => void } | { readonly ok: false; readonly code: string } {
  let safeLock: string
  try {
    const safeDir = assertSafePath(dirname(lockPath), { allowedRoots: [workspaceRoot] })
    safeLock = join(safeDir, basename(lockPath))
  } catch (error) {
    return {
      ok: false,
      code: error instanceof PathJailError ? 'excel-source-outside-workspace' : 'excel-writeback-lock-failed',
    }
  }
  const lock = openExclusiveLock0600(safeLock, `${String(process.pid)}\n`)
  if (!lock.ok) {
    return {
      ok: false,
      code: lock.reason === 'exists' ? 'excel-writeback-lock-conflict' : 'excel-writeback-lock-failed',
    }
  }
  return { ok: true, release: lock.release }
}

function cellPosition(ref: string): { readonly row: number, readonly column: number } | null {
  const match = /^([A-Z]+)(\d+)$/u.exec(ref.toUpperCase())
  if (match === null) return null
  const row = Number.parseInt(match[2]!, 10)
  const column = colRefToIndex(match[1]!)
  return Number.isSafeInteger(row) && row > 0 && column >= 0 ? { row, column } : null
}

function numericValue(text: string | undefined): number | null {
  if (text === undefined) return null
  const clean = text.replaceAll(',', '').replace(/[¥$€£%\s]/gu, '')
  if (clean === '' || !/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/u.test(clean)) return null
  const value = Number(clean)
  return Number.isFinite(value) ? value : null
}

function normalizedMargin(value: number, label: string, raw: string | undefined): number {
  const percentLabel = label.includes('%') || (raw !== undefined && raw.includes('%'))
  return percentLabel || value > 1.5 ? value / 100 : value
}

function findNearbyNumber(sheet: XlsxSheet, labelRef: string): { readonly value: number, readonly cellRef: string } | null {
  const position = cellPosition(labelRef)
  if (position === null) return null
  for (let offset = 1; offset <= 3; offset += 1) {
    const ref = `${indexToColRef(position.column + offset)}${String(position.row)}`
    const value = numericValue(sheet.cells.get(ref)?.value)
    if (value !== null) return { value, cellRef: ref }
  }
  for (let offset = 1; offset <= 3; offset += 1) {
    const ref = `${indexToColRef(position.column)}${String(position.row + offset)}`
    const value = numericValue(sheet.cells.get(ref)?.value)
    if (value !== null) return { value, cellRef: ref }
  }
  return null
}

function formatDeterministicRedlineStrings(
  rule: ExcelRedlineRow['rule'],
  observed: number | null,
  threshold: number,
): { readonly observedText: string; readonly thresholdText: string } {
  const thresholdText = rule === 'gross-margin'
    ? `审查底线 ≥ ${(threshold * 100).toFixed(1)}%`
    : `审查上限 ≤ ${threshold.toFixed(2)}`
  if (observed === null) {
    return { observedText: '未找到可核对数值', thresholdText }
  }
  const observedText = rule === 'gross-margin'
    ? `毛利率 ${(observed * 100).toFixed(1)}%`
    : `保本 ROAS ${observed.toFixed(2)}`
  return { observedText, thresholdText }
}

function parseDeltaOperand(value: string | null): { readonly num: number; readonly currency: string; readonly isPercent: boolean; readonly decimals: number } | null {
  if (value === null) return null
  const trimmed = value.trim()
  if (trimmed === '') return null
  const isPercent = trimmed.endsWith('%')
  const withoutPct = isPercent ? trimmed.slice(0, -1).trim() : trimmed
  const match = /^([+-]?)\s*([¥$€£]?)\s*([\d,]+(?:\.\d+)?|\.\d+)$/u.exec(withoutPct)
  if (match === null) return null
  const sign = match[1] === '-' ? -1 : 1
  const currency = match[2] ?? ''
  if (isPercent && currency !== '') return null
  const numericText = match[3]!.replaceAll(',', '')
  const parsed = Number(numericText) * sign
  if (!Number.isFinite(parsed)) return null
  const dot = numericText.indexOf('.')
  const decimals = dot === -1 ? 0 : Math.min(4, numericText.length - dot - 1)
  return { num: parsed, currency, isPercent, decimals }
}

/** Deterministic backend cell delta string (e.g. `+€5.00`, `+3.4%`, `-0.64`). Returns undefined for non-numeric cells. */
export function deterministicCellDeltaText(oldValue: string | null, newValue: string | null): string | undefined {
  const prev = parseDeltaOperand(oldValue)
  const next = parseDeltaOperand(newValue)
  if (prev === null || next === null) return undefined
  if (prev.isPercent !== next.isPercent || prev.currency !== next.currency) return undefined
  const diff = next.num - prev.num
  if (Math.abs(diff) < 1e-9) return '0'
  const sign = diff > 0 ? '+' : '-'
  const decimals = Math.max(prev.decimals, next.decimals)
  const absNum = Math.abs(diff)
  const magStr = decimals > 0 ? absNum.toFixed(decimals) : String(Math.round(absNum))
  return `${sign}${prev.currency}${magStr}${prev.isPercent ? '%' : ''}`
}

function redlineState(rule: ExcelRedlineRow['rule'], observed: number, regression: boolean): ExcelRedlineState {
  if (rule === 'gross-margin') {
    if (observed <= 0) return 'danger'
    if (observed < GROSS_MARGIN_FLOOR) return 'warn'
    return regression ? 'warn' : 'ok'
  }
  if (observed <= 1) return 'danger'
  if (observed > BREAK_EVEN_ROAS_CEILING) return 'warn'
  return regression ? 'warn' : 'ok'
}

/** Evaluate the labelled financial rows in the draft. Old values are read from the original's
 *  same sheet + label ref so a regression is a comparison of like cells, never a global max. */
export function evaluateFinancialRedlines(
  oldSheets: readonly XlsxSheet[],
  newSheets: readonly XlsxSheet[],
): readonly ExcelRedlineRow[] {
  const rows: ExcelRedlineRow[] = []
  for (const sheet of newSheets) {
    for (const [ref, cell] of sheet.cells) {
      const label = cell.value.trim()
      if (label === '') continue
      const rule = GROSS_MARGIN_LABEL.test(label)
        ? 'gross-margin' as const
        : BREAK_EVEN_LABEL.test(label)
          ? 'break-even-roas' as const
          : null
      if (rule === null) continue
      const threshold = rule === 'gross-margin' ? GROSS_MARGIN_FLOOR : BREAK_EVEN_ROAS_CEILING
      const found = findNearbyNumber(sheet, ref)
      if (found === null) {
        const text = formatDeterministicRedlineStrings(rule, null, threshold)
        rows.push({
          rule,
          label: label.slice(0, 80),
          cellRef: ref,
          observed: null,
          threshold,
          state: 'not-evaluated',
          regression: false,
          observedText: text.observedText,
          thresholdText: text.thresholdText,
        })
        if (rows.length >= MAX_REDLINE_ROWS) return rows
        continue
      }
      const observed = rule === 'gross-margin'
        ? normalizedMargin(found.value, label, sheet.cells.get(found.cellRef)?.value)
        : found.value
      const oldSheet = oldSheets.find((candidate) => candidate.name === sheet.name)
      const oldFound = oldSheet === undefined ? null : findNearbyNumber(oldSheet, ref)
      const oldObserved = oldFound === null || oldSheet === undefined
        ? null
        : rule === 'gross-margin'
          ? normalizedMargin(oldFound.value, label, oldSheet.cells.get(oldFound.cellRef)?.value)
          : oldFound.value
      const regression = oldObserved !== null && (rule === 'gross-margin'
        ? observed < oldObserved - 0.05
        : observed > oldObserved + 1)
      const text = formatDeterministicRedlineStrings(rule, observed, threshold)
      rows.push({
        rule,
        label: label.slice(0, 80),
        cellRef: found.cellRef,
        observed,
        threshold,
        state: redlineState(rule, observed, regression),
        regression,
        observedText: text.observedText,
        thresholdText: text.thresholdText,
      })
      if (rows.length >= MAX_REDLINE_ROWS) return rows
    }
  }
  return rows
}

interface DiffResult {
  readonly changes: readonly ExcelCellChange[]
  readonly changeCounts: Record<ExcelCellChangeType, number>
  readonly truncated: boolean
}

/** Cell-level diff over the union of sheets and cell refs. Empty cells are not changes; a cell
 *  that only moved formula text is still a formula change. */
export function diffWorkbooks(oldSheets: readonly XlsxSheet[], newSheets: readonly XlsxSheet[]): DiffResult {
  const changeCounts: Record<ExcelCellChangeType, number> = {
    added: 0,
    removed: 0,
    'value-changed': 0,
    'formula-changed': 0,
    'value-and-formula-changed': 0,
  }
  const changes: ExcelCellChange[] = []
  let truncated = false
  const sheetNames = [...new Set([...oldSheets.map((sheet) => sheet.name), ...newSheets.map((sheet) => sheet.name)])]
  for (const sheetName of sheetNames) {
    const oldCells: ReadonlyMap<string, XlsxCell> = oldSheets.find((sheet) => sheet.name === sheetName)?.cells ?? new Map<string, XlsxCell>()
    const newCells: ReadonlyMap<string, XlsxCell> = newSheets.find((sheet) => sheet.name === sheetName)?.cells ?? new Map<string, XlsxCell>()
    const refs = [...new Set([...oldCells.keys(), ...newCells.keys()])]
    refs.sort((left, right) => {
      const a = cellPosition(left)
      const b = cellPosition(right)
      if (a === null || b === null) return left.localeCompare(right, 'en')
      return a.row !== b.row ? a.row - b.row : a.column - b.column
    })
    for (const ref of refs) {
      const before = oldCells.get(ref)
      const after = newCells.get(ref)
      const oldValue = before?.value ?? null
      const newValue = after?.value ?? null
      const oldFormula = before?.formula ?? null
      const newFormula = after?.formula ?? null
      let changeType: ExcelCellChangeType | null = null
      if (before === undefined) changeType = 'added'
      else if (after === undefined) changeType = 'removed'
      else {
        const valueChanged = oldValue !== newValue
        const formulaChanged = oldFormula !== newFormula
        if (valueChanged && formulaChanged) changeType = 'value-and-formula-changed'
        else if (valueChanged) changeType = 'value-changed'
        else if (formulaChanged) changeType = 'formula-changed'
      }
      if (changeType === null) continue
      changeCounts[changeType] += 1
      if (changes.length < MAX_CHANGES) {
        const deltaText = deterministicCellDeltaText(oldValue, newValue)
        changes.push({
          sheetName,
          cellRef: ref,
          changeType,
          oldValue,
          newValue,
          oldFormula,
          newFormula,
          ...(deltaText === undefined ? {} : { deltaText }),
        })
      } else {
        truncated = true
      }
    }
  }
  return { changes, changeCounts, truncated }
}

function refuse(code: string): ExcelDiffOpenOutcome {
  return { state: 'refused', code }
}

/** Build static-write ops for every cell whose draft has no formula. The formula-preserving
 *  patcher then rejects any op targeting an original formula cell (normal or shared) while
 *  allowing formula-to-formula updates already accepted by the review contract. */
function collectFormulaGuardOps(
  originalSheets: readonly XlsxSheet[],
  draftSheets: readonly XlsxSheet[],
): readonly SpreadsheetPatchOp[] {
  const ops: SpreadsheetPatchOp[] = []
  for (const draftSheet of draftSheets) {
    const originalCells = originalSheets.find((sheet) => sheet.name === draftSheet.name)?.cells
    for (const [ref, cell] of draftSheet.cells) {
      if (cell.formula !== null) continue
      const before = originalCells?.get(ref)
      if (before !== undefined && before.formula === null && before.value === cell.value) continue
      ops.push({ sheet: draftSheet.name, cellRef: ref, nextValue: cell.value, reason: 'excel-diff-confirm' })
    }
  }
  for (const originalSheet of originalSheets) {
    const draftCells = draftSheets.find((sheet) => sheet.name === originalSheet.name)?.cells
    for (const [ref, cell] of originalSheet.cells) {
      if (cell.formula === null || draftCells?.get(ref) !== undefined) continue
      ops.push({ sheet: originalSheet.name, cellRef: ref, nextValue: '', reason: 'excel-diff-confirm-formula-removed' })
    }
  }
  return ops
}

export function createExcelDiffEngine(options: ExcelDiffEngineOptions): ExcelDiffEngine {
  const now = options.now ?? (() => new Date().toISOString())
  const prepared = new Map<string, PreparedReview>()

  const purgeExpired = (): void => {
    const current = Date.now()
    for (const [reviewId, review] of prepared) {
      if (review.expiresAt <= current) prepared.delete(reviewId)
    }
  }

  const ledgerPath = options.ledgerPath ?? join(options.dataRoot, DATA_FILES.mattersExcelWriteback)
  const backupDir = join(dirname(ledgerPath), 'excel-writeback-backups')
  const originalTargets = new Map<string, { readonly workspaceRoot: string; readonly originalPath: string }>()

  const { readLedgerRecords, writeLedgerRecords, writePendingLedger, readLifecycleRevision, bindLifecycle, retryLifecycle } =
    createExcelLifecycleLedger(
      ledgerPath,
      options.dataRoot,
      options.lifecycle,
      (safePath, records) => savePersistedArray(safePath, 'records', records).ok,
      (safePath, records) => writeAtomicJson0600Fsync(safePath, { schemaVersion: 1, records }).ok,
    )

  const formatDiffLines = (changes: readonly ExcelCellChange[]): readonly string[] => (
    changes.slice(0, 24).map((change) => {
      const before = `${change.oldValue ?? '—'}${change.oldFormula !== null ? ` (=${change.oldFormula})` : ''}`
      const after = `${change.newValue ?? '—'}${change.newFormula !== null ? ` (=${change.newFormula})` : ''}`
      const delta = change.deltaText ?? '—'
      return `${change.sheetName}!${change.cellRef}: ${before} → ${after} (${delta})`
    })
  )

  const recordToSnapshot = (record: Record<string, unknown>): ExcelWritebackSnapshot | null => {
    if (record.pending === true) return null
    if (typeof record.reviewId !== 'string' || typeof record.matterRef !== 'string' || typeof record.path !== 'string') return null
    if (typeof record.backupFileName !== 'string' || typeof record.originalSha256 !== 'string' || typeof record.draftSha256 !== 'string') return null
    if (typeof record.at !== 'string') return null
    const undoState = record.undoState === 'restored' ? 'restored' : 'available'
    const diffLines = Array.isArray(record.diffLines)
      ? record.diffLines.filter((line): line is string => typeof line === 'string')
      : []
    return {
      reviewId: record.reviewId,
      matterRef: record.matterRef,
      path: record.path,
      originalSha256: record.originalSha256,
      draftSha256: record.draftSha256,
      originalBytes: typeof record.originalBytes === 'number' ? record.originalBytes : 0,
      draftBytes: typeof record.bytes === 'number' ? record.bytes : 0,
      writtenAt: record.at,
      backupFileName: record.backupFileName,
      undoState,
      restoredAt: typeof record.restoredAt === 'string' ? record.restoredAt : null,
      diffLines,
    }
  }

  const prepare = (request: ExcelDiffPrepareRequest): ExcelDiffOpenOutcome => {
    purgeExpired()
    if (request.matterRef.trim() === '') return refuse('excel-matter-required')
    const relative = safeRelativePath(request.path)
    if (relative === null) return refuse('excel-source-path-invalid')
    const draftRelative = draftPathOf(relative)
    if (draftRelative === null) return refuse('excel-source-not-xlsx')
    if (!isAbsolute(request.workspaceRoot)) return refuse('excel-workspace-untrusted')

    let originalPath: string
    let draftPath: string
    try {
      originalPath = assertSafePath(join(request.workspaceRoot, relative), { allowedRoots: [request.workspaceRoot] })
      draftPath = assertSafePath(join(request.workspaceRoot, draftRelative), { allowedRoots: [request.workspaceRoot] })
    } catch (error) {
      return refuse(error instanceof PathJailError ? 'excel-source-outside-workspace' : 'excel-source-unreadable')
    }
    if (!existsSync(originalPath)) return refuse('excel-source-missing')
    if (!existsSync(draftPath)) return refuse('excel-draft-missing')

    const originalSnapshot = readOriginalWithStat(originalPath)
    if (!originalSnapshot.ok) return refuse('excel-source-unreadable')
    const originalBytes = originalSnapshot.bytes
    const draftBytes = readBoundedFile(draftPath)
    if (draftBytes === null) return refuse('excel-draft-unreadable')

    const originalRead = readXlsxWorkbook(originalBytes)
    if (originalRead.state !== 'read') return { state: 'unsupported', code: originalRead.code, side: 'original' }
    const draftRead = readXlsxWorkbook(draftBytes)
    if (draftRead.state !== 'read') return { state: 'unsupported', code: draftRead.code, side: 'draft' }

    const diff = diffWorkbooks(originalRead.sheets, draftRead.sheets)
    const redlines = evaluateFinancialRedlines(originalRead.sheets, draftRead.sheets)
    const reviewId = randomUUID()
    const preparedAt = now()
    const review: ExcelDiffReviewView = {
      reviewId,
      matterRef: request.matterRef,
      fileName: relative.split('/').at(-1) ?? relative,
      path: relative,
      originalSha256: sha256OfBytes(originalBytes),
      draftSha256: sha256OfBytes(draftBytes),
      originalBytes: originalBytes.length,
      draftBytes: draftBytes.length,
      preparedAt,
      changes: diff.changes,
      changeCounts: diff.changeCounts,
      redlines,
      truncated: diff.truncated,
    }
    prepared.set(reviewId, {
      reviewId,
      matterRef: request.matterRef,
      workspaceRoot: request.workspaceRoot,
      originalPath,
      draftPath,
      originalSha256: review.originalSha256,
      draftSha256: review.draftSha256,
      originalBytes: review.originalBytes,
      draftBytes: review.draftBytes,
      originalIno: originalSnapshot.ino,
      originalMtimeMs: originalSnapshot.mtimeMs,
      expiresAt: Date.now() + REVIEW_TTL_MS,
      view: review,
    })
    return { state: 'opened', review }
  }

  const read = (reviewId: string): ExcelDiffReadOutcome => {
    purgeExpired()
    const review = prepared.get(reviewId)
    return review === undefined
      ? { state: 'refused', code: 'excel-review-unavailable' }
      : { state: 'read', review: review.view }
  }

  const discard = (reviewId: string): ExcelDiffDiscardOutcome => {
    purgeExpired()
    return prepared.delete(reviewId) ? { state: 'discarded' } : { state: 'refused', code: 'excel-review-unavailable' }
  }

  const atomicReplace0600 = (destPath: string, allowedRoot: string, bytes: Buffer): 'ok' | 'busy' | 'failed' => {
    const tempPath = `${destPath}.${randomUUID()}.tmp`
    try {
      mkdirSync(assertSafePath(dirname(destPath), { allowedRoots: [allowedRoot] }), { recursive: true })
      const fd = openSync(tempPath, 'wx', 0o600)
      try { writeSync(fd, bytes); fsyncSync(fd) } finally { closeSync(fd) }
    } catch {
      try { rmSync(tempPath, { force: true }) } catch { /* best-effort */ }
      return 'failed'
    }
    if (existsSync(destPath)) {
      let probeFd: number | undefined
      try {
        probeFd = openSync(destPath, constants.O_RDWR | constants.O_NOFOLLOW)
      } catch (error) {
        try { rmSync(tempPath, { force: true }) } catch { /* best-effort */ }
        return isFileBusyError(error) ? 'busy' : 'failed'
      } finally {
        if (probeFd !== undefined) {
          try { closeSync(probeFd) } catch { /* best-effort */ }
        }
      }
    }
    try {
      renameSync(tempPath, destPath)
    } catch (error) {
      try { rmSync(tempPath, { force: true }) } catch { /* best-effort */ }
      return isFileBusyError(error) ? 'busy' : 'failed'
    }
    try {
      const dirFd = openSync(dirname(destPath), 'r')
      try { fsyncSync(dirFd) } finally { closeSync(dirFd) }
    } catch { /* platform may not allow opening a directory */ }
    return 'ok'
  }

  const confirmLocked = (
    review: PreparedReview,
    reviewId: string,
    originalPath: string,
    draftPath: string,
  ): ExcelDiffWriteOutcome => {
    const ledgerBefore = readLedgerRecords()
    if (ledgerBefore.state === 'corrupt') return { state: 'refused', code: 'ledger-corrupt' }
    const priorRecords = [...ledgerBefore.records]

    const draftBytes = readBoundedFile(draftPath)
    if (draftBytes === null) return { state: 'refused', code: 'excel-draft-unreadable' }
    if (sha256OfBytes(draftBytes) !== review.draftSha256) return { state: 'refused', code: 'excel-draft-tampered' }

    // Re-verify the original through one O_NOFOLLOW descriptor so ino/mtime/sha256 all describe
    // the exact bytes returned, with no symlink swap or path re-stat between checks and write.
    const originalSnapshot = readOriginalWithStat(originalPath)
    if (!originalSnapshot.ok) return { state: 'refused', code: originalSnapshot.code }
    if (originalSnapshot.ino !== review.originalIno || originalSnapshot.mtimeMs !== review.originalMtimeMs) {
      return { state: 'refused', code: 'excel-original-changed' }
    }
    const backupBytes = originalSnapshot.bytes
    if (sha256OfBytes(backupBytes) !== review.originalSha256) {
      return { state: 'refused', code: 'excel-original-changed' }
    }

    const originalRead = readXlsxWorkbook(backupBytes)
    const draftRead = readXlsxWorkbook(draftBytes)
    if (originalRead.state !== 'read' || draftRead.state !== 'read') {
      return { state: 'refused', code: 'excel-formula-guard-unreadable' }
    }
    const guardOps = collectFormulaGuardOps(originalRead.sheets, draftRead.sheets)
    const formulaGuard = guardOps.length === 0
      ? null
      : patchSpreadsheetBytes(backupBytes, guardOps)
    if (formulaGuard !== null && !formulaGuard.ok) {
      return {
        state: 'refused',
        code: formulaGuard.code === 'ERR_FORMULA_CELL_PROTECTED' ? formulaGuard.code : 'excel-formula-guard-failed',
      }
    }

    const backupFileName = `${reviewId}.xlsx`
    try {
      mkdirSync(backupDir, { recursive: true, mode: 0o700 })
      const backupPath = assertSafePath(join(backupDir, backupFileName), { allowedRoots: [options.dataRoot] })
      if (!writeAtomicBytes0600(backupPath, backupBytes).ok) {
        return { state: 'refused', code: 'excel-backup-failed' }
      }
    } catch {
      return { state: 'refused', code: 'excel-backup-failed' }
    }

    const lifecycleRevisionId = readLifecycleRevision(review.matterRef)
    const writtenAt = now()
    const diffLines = formatDiffLines(review.view.changes)
    const binding = bindLifecycle(reviewId, 'write', writtenAt, lifecycleRevisionId)
    const recordBase: Record<string, unknown> = {
      at: writtenAt, reviewId, matterRef: review.matterRef, workspaceRoot: review.workspaceRoot,
      path: review.view.path, originalSha256: review.originalSha256, draftSha256: review.draftSha256,
      originalBytes: review.originalBytes, bytes: review.draftBytes, changes: review.view.changes.length,
      redlineWarnings: review.view.redlines.filter((row) => row.state === 'warn' || row.state === 'danger').length,
      formulaPreserved: true, formulaGuard: formulaGuard === null ? 'no-static-write' : 'passed',
      recalculatedFormulas: formulaGuard === null ? 0 : formulaGuard.recalculatedFormulas.length,
      backupFileName, backupSha256: review.originalSha256, undoState: 'available', restoredAt: null,
      diffLines, cellChanges: review.view.changes, truncated: review.view.truncated,
      ...(binding === undefined ? {} : { lifecycle: { write: binding } }),
    }

    // Phase 1: durably persist an intent row (fsync) before touching the workbook.
    const pendingRecord: Record<string, unknown> = { ...recordBase, pending: true }
    const pending = writePendingLedger([...priorRecords, pendingRecord])
    if (pending !== 'recorded') {
      return { state: 'refused', code: pending === 'ledger-corrupt' ? 'ledger-corrupt' : 'excel-ledger-write-failed' }
    }

    const revertPendingLedger = (): void => {
      try {
        if (ledgerBefore.state === 'absent') {
          const safeLedger = assertSafePath(ledgerPath, { allowedRoots: [options.dataRoot] })
          rmSync(safeLedger, { force: true })
          return
        }
        writePendingLedger(priorRecords)
      } catch { /* best-effort pending-row cleanup */ }
    }

    // Phase 2: replace the workbook, then commit the ledger row. A commit failure restores the
    // original bytes atomically and refuses; a modified workbook without ledger proof is forbidden.
    const replaceOutcome = atomicReplace0600(originalPath, review.workspaceRoot, draftBytes)
    if (replaceOutcome !== 'ok') {
      revertPendingLedger()
      return {
        state: 'refused',
        code: replaceOutcome === 'busy' ? 'excel-file-open-in-excel' : 'excel-write-failed',
      }
    }

    let mode = '0600'
    try { if ((statSync(originalPath).mode & 0o777) !== 0o600) mode = 'unverified' } catch { mode = 'unverified' }

    const ledger = writeLedgerRecords([...priorRecords, { ...recordBase, mode }])
    if (ledger !== 'recorded') {
      const restored = atomicReplace0600(originalPath, review.workspaceRoot, backupBytes) === 'ok'
      const restoredBytes = restored ? readBoundedFile(originalPath) : null
      const restoreVerified = restored && restoredBytes !== null && restoredBytes.equals(backupBytes)
      revertPendingLedger()
      return {
        state: 'refused',
        code: restoreVerified
          ? (ledger === 'ledger-corrupt' ? 'ledger-corrupt' : 'excel-ledger-write-failed')
          : 'excel-writeback-rollback-failed',
      }
    }

    originalTargets.set(reviewId, { workspaceRoot: review.workspaceRoot, originalPath })
    options.onWritebackSnapshot?.({
      reviewId, matterRef: review.matterRef, path: review.view.path,
      originalSha256: review.originalSha256, draftSha256: review.draftSha256,
      originalBytes: review.originalBytes, draftBytes: review.draftBytes,
      writtenAt, backupFileName, undoState: 'available', restoredAt: null, diffLines,
    })
    return {
      state: 'written', receiptRef: `xlsx-${randomUUID()}`,
      revisionId: `rev-${review.draftSha256.replace(/^sha256:/u, '').slice(0, 12)}`,
      draftSha256: review.draftSha256, writtenAt, ledger: 'recorded',
      ...(options.lifecycle === undefined ? {} : { canonical: binding?.revisionId !== undefined
        ? retryLifecycle(reviewId, 'write', review.matterRef) : { kind: 'pending' as const } }),
    }
  }

  const confirm = (reviewId: string, admittedMatterRef?: string): ExcelDiffWriteOutcome => {
    purgeExpired()
    const review = prepared.get(reviewId)
    if (review === undefined) return { state: 'refused', code: 'excel-review-unavailable' }
    // The caller's admitted matter, when the precheck supplied one, must be the matter this
    // review was prepared for; a stale review cannot be redirected to another business object.
    if (admittedMatterRef !== undefined && review.matterRef !== admittedMatterRef) {
      prepared.delete(reviewId)
      return { state: 'refused', code: 'excel-matter-mismatch' }
    }
    // Single use: every exit after this point invalidates the prepared card. A retry must
    // prepare again, which re-reads both files and re-binds both hashes.
    prepared.delete(reviewId)

    let originalPath: string
    let draftPath: string
    try {
      originalPath = assertSafePath(review.originalPath, { allowedRoots: [review.workspaceRoot] })
      draftPath = assertSafePath(review.draftPath, { allowedRoots: [review.workspaceRoot] })
    } catch (error) {
      return { state: 'refused', code: error instanceof PathJailError ? 'excel-source-outside-workspace' : 'excel-source-unreadable' }
    }

    // Excel keeps a `~$<basename>` companion lock while a workbook is open; refuse before locking.
    const excelOwnerLockPath = join(dirname(originalPath), `~$${basename(originalPath)}`)
    if (pathEntryExists(excelOwnerLockPath)) {
      return { state: 'refused', code: 'excel-file-open-in-excel' }
    }

    const lockPath = join(dirname(originalPath), `${basename(originalPath)}.sage-writeback.lock`)
    const lock = acquireWritebackLock(lockPath, review.workspaceRoot)
    if (!lock.ok) return { state: 'refused', code: lock.code }
    try {
      return confirmLocked(review, reviewId, originalPath, draftPath)
    } finally {
      lock.release()
    }
  }

  const parseStoredCellChange = (item: unknown): ExcelCellChange | null => {
    if (!isRecord(item) || typeof item.sheetName !== 'string' || typeof item.cellRef !== 'string') return null
    const ct = item.changeType
    if (ct !== 'added' && ct !== 'removed' && ct !== 'value-changed' && ct !== 'formula-changed' && ct !== 'value-and-formula-changed') return null
    const strOrNull = (v: unknown): string | null => (v === null || typeof v === 'string' ? v : null)
    return {
      sheetName: item.sheetName, cellRef: item.cellRef, changeType: ct,
      oldValue: strOrNull(item.oldValue), newValue: strOrNull(item.newValue),
      oldFormula: strOrNull(item.oldFormula), newFormula: strOrNull(item.newFormula),
      ...(typeof item.deltaText === 'string' ? { deltaText: item.deltaText } : {}),
    }
  }

  const groupChangesByRow = (changes: readonly ExcelCellChange[]): readonly ExcelSnapshotRowDiff[] => {
    const groups = new Map<string, { readonly sheetName: string; readonly rowNumber: number; readonly cells: ExcelCellChange[] }>()
    for (const change of changes) {
      const rowNumber = cellPosition(change.cellRef)?.row ?? 0
      const key = `${change.sheetName}\u0000${String(rowNumber)}`
      const existing = groups.get(key)
      if (existing !== undefined) existing.cells.push(change)
      else groups.set(key, { sheetName: change.sheetName, rowNumber, cells: [change] })
    }
    return [...groups.values()]
  }

  const canonicalWorkspaceOfRecord = (record: Record<string, unknown>, reviewId: string): string | null => {
    const raw = typeof record.workspaceRoot === 'string' && isAbsolute(record.workspaceRoot)
      ? record.workspaceRoot
      : originalTargets.get(reviewId)?.workspaceRoot
    if (raw === undefined) return null
    const checked = checkSafePath(raw, { allowedRoots: [raw] })
    return checked.ok ? checked.canonical : null
  }

  const computeCurrentDiskSha256 = (canonicalRoot: string, relativePath: string): string | null => {
    try {
      const targetPath = assertSafePath(join(canonicalRoot, relativePath), { allowedRoots: [canonicalRoot] })
      const bytes = existsSync(targetPath) ? readBoundedFile(targetPath) : null
      return bytes === null ? null : sha256OfBytes(bytes)
    } catch { return null }
  }

  const isKnownWorkspaceRoot = (canonicalWorkspaceRoot: string): boolean => {
    const ledgerView = readLedgerRecords()
    if (ledgerView.state === 'read') {
      for (const record of ledgerView.records) {
        const id = typeof record.reviewId === 'string' ? record.reviewId : ''
        if (id !== '' && canonicalWorkspaceOfRecord(record, id) === canonicalWorkspaceRoot) return true
      }
    }
    for (const target of originalTargets.values()) {
      const checked = checkSafePath(target.workspaceRoot, { allowedRoots: [target.workspaceRoot] })
      if (checked.ok && checked.canonical === canonicalWorkspaceRoot) return true
    }
    return false
  }

  const listSnapshots = (matterRef?: string): readonly ExcelWritebackSnapshot[] => {
    const ledgerView = readLedgerRecords()
    if (ledgerView.state !== 'read') return []
    return ledgerView.records
      .map(recordToSnapshot)
      .filter((entry): entry is ExcelWritebackSnapshot => entry !== null && (matterRef === undefined || entry.matterRef === matterRef))
      .reverse()
  }

  const listWorkspaceSnapshots = (input: { readonly workspaceRoot?: string; readonly path?: string; readonly matterRef?: string } = {}): ExcelDiffSnapshotsOutcome => {
    const ledgerView = readLedgerRecords()
    if (ledgerView.state === 'corrupt') return { state: 'refused', code: 'ledger-corrupt' }
    let filterCanonicalRoot: string | undefined
    if (input.workspaceRoot !== undefined) {
      if (!isAbsolute(input.workspaceRoot)) return { state: 'refused', code: 'excel-workspace-untrusted' }
      const checkedRoot = checkSafePath(input.workspaceRoot, { allowedRoots: [input.workspaceRoot] })
      if (!checkedRoot.ok) return { state: 'refused', code: 'excel-workspace-untrusted' }
      filterCanonicalRoot = checkedRoot.canonical
    }
    let filterPath: string | undefined
    if (input.path !== undefined) {
      const safe = safeRelativePath(input.path)
      if (safe === null) return { state: 'refused', code: 'excel-source-path-invalid' }
      filterPath = safe
    }
    const diskHashCache = new Map<string, string | null>()
    const getDiskSha = (root: string, relPath: string): string | null => {
      const key = `${root}\u0000${relPath}`
      if (diskHashCache.has(key)) return diskHashCache.get(key) ?? null
      const sha = computeCurrentDiskSha256(root, relPath)
      diskHashCache.set(key, sha)
      return sha
    }
    const records = ledgerView.state === 'read' ? ledgerView.records : []
    const matched: Array<{ readonly index: number; readonly summary: ExcelWritebackSnapshotSummary }> = []
    for (let index = 0; index < records.length; index += 1) {
      const record = records[index]!
      const snapshot = recordToSnapshot(record)
      if (snapshot === null) continue
      if (input.matterRef !== undefined && snapshot.matterRef !== input.matterRef) continue
      if (filterPath !== undefined && snapshot.path !== filterPath) continue
      const recRoot = canonicalWorkspaceOfRecord(record, snapshot.reviewId)
      if (recRoot === null || (filterCanonicalRoot !== undefined && recRoot !== filterCanonicalRoot)) continue
      const currentDiskSha256 = getDiskSha(recRoot, snapshot.path)
      const changedCellsCount = typeof record.changes === 'number' && Number.isSafeInteger(record.changes) && record.changes >= 0
        ? record.changes
        : snapshot.diffLines.length
      matched.push({
        index,
        summary: {
          snapshotId: snapshot.reviewId, reviewId: snapshot.reviewId, matterRef: snapshot.matterRef,
          path: snapshot.path, createdAt: snapshot.writtenAt, writtenAt: snapshot.writtenAt,
          beforeSha256: snapshot.originalSha256, afterSha256: snapshot.draftSha256,
          originalSha256: snapshot.originalSha256, draftSha256: snapshot.draftSha256,
          currentDiskSha256, beforeBytes: snapshot.originalBytes, afterBytes: snapshot.draftBytes,
          changedCellsCount,
          diskConflict: snapshot.undoState === 'available' && currentDiskSha256 !== snapshot.draftSha256,
          undoState: snapshot.undoState, restoredAt: snapshot.restoredAt, diffLines: snapshot.diffLines,
        },
      })
    }
    matched.sort((l, r) => (r.summary.createdAt.localeCompare(l.summary.createdAt) || (r.index - l.index)))
    return { state: 'snapshots-listed', snapshots: matched.map((item) => item.summary) }
  }

  const readSnapshotDiff = (
    snapshotId: string,
    filter?: { readonly workspaceRoot?: string; readonly matterRef?: string },
  ): ExcelDiffSnapshotDiffOutcome => {
    const ledgerView = readLedgerRecords()
    if (ledgerView.state === 'corrupt') return { state: 'refused', code: 'ledger-corrupt' }
    const record = ledgerView.state === 'read'
      ? ledgerView.records.find((entry) => entry.reviewId === snapshotId)
      : undefined
    if (record === undefined) return { state: 'refused', code: 'excel-snapshot-missing' }
    if (record.pending === true) return { state: 'refused', code: 'excel-snapshot-pending' }
    const snapshot = recordToSnapshot(record)
    if (snapshot === null) return { state: 'refused', code: 'excel-snapshot-invalid' }
    if (filter?.matterRef !== undefined && snapshot.matterRef !== filter.matterRef) return { state: 'refused', code: 'excel-matter-mismatch' }
    const canonicalStored = canonicalWorkspaceOfRecord(record, snapshot.reviewId)
    if (canonicalStored === null) return { state: 'refused', code: 'excel-workspace-untrusted' }
    if (filter?.workspaceRoot !== undefined) {
      const candidate = checkSafePath(filter.workspaceRoot, { allowedRoots: [filter.workspaceRoot] })
      if (!candidate.ok || candidate.canonical !== canonicalStored) return { state: 'refused', code: 'excel-workspace-untrusted' }
    }
    let changes: readonly ExcelCellChange[] = Array.isArray(record.cellChanges)
      ? record.cellChanges.map(parseStoredCellChange).filter((entry): entry is ExcelCellChange => entry !== null)
      : []
    let truncated = record.truncated === true
    if (changes.length === 0 && !Array.isArray(record.cellChanges)) {
      try {
        const backupPath = assertSafePath(join(backupDir, snapshot.backupFileName), { allowedRoots: [options.dataRoot] })
        const targetPath = assertSafePath(join(canonicalStored, snapshot.path), { allowedRoots: [canonicalStored] })
        const beforeBytes = readBoundedFile(backupPath)
        const afterBytes = readBoundedFile(targetPath)
        if (beforeBytes !== null && afterBytes !== null) {
          const beforeWb = readXlsxWorkbook(beforeBytes)
          const afterWb = readXlsxWorkbook(afterBytes)
          if (beforeWb.state === 'read' && afterWb.state === 'read') {
            const computed = diffWorkbooks(beforeWb.sheets, afterWb.sheets)
            changes = computed.changes
            truncated = computed.truncated
          }
        }
      } catch { /* fall back to recorded diffLines */ }
    }
    const currentDiskSha256 = computeCurrentDiskSha256(canonicalStored, snapshot.path)
    const changedCellsCount = typeof record.changes === 'number' && Number.isSafeInteger(record.changes) && record.changes >= 0
      ? record.changes
      : (changes.length > 0 ? changes.length : snapshot.diffLines.length)
    const diffLines = snapshot.diffLines.length > 0 ? snapshot.diffLines : formatDiffLines(changes)
    return {
      state: 'snapshot-diff',
      diff: {
        snapshotId: snapshot.reviewId, reviewId: snapshot.reviewId, matterRef: snapshot.matterRef,
        path: snapshot.path, createdAt: snapshot.writtenAt,
        beforeSha256: snapshot.originalSha256, afterSha256: snapshot.draftSha256,
        currentDiskSha256,
        diskConflict: snapshot.undoState === 'available' && currentDiskSha256 !== snapshot.draftSha256,
        undoState: snapshot.undoState, changedCellsCount, changes,
        rows: groupChangesByRow(changes), diffLines, truncated,
      },
    }
  }

  const previewWorkbook = (input: { readonly workspaceRoot: string; readonly path: string }): ExcelWorkbookPreviewOutcome => {
    const relative = safeRelativePath(input.path)
    if (relative === null) return { state: 'refused', code: 'excel-source-path-invalid' }
    if (!/\.xlsx$/iu.test(relative)) return { state: 'refused', code: 'excel-source-not-xlsx' }
    if (!isAbsolute(input.workspaceRoot)) return { state: 'refused', code: 'excel-workspace-untrusted' }
    let targetPath: string
    try {
      targetPath = assertSafePath(join(input.workspaceRoot, relative), { allowedRoots: [input.workspaceRoot] })
    } catch (error) {
      return { state: 'refused', code: error instanceof PathJailError ? 'excel-source-outside-workspace' : 'excel-source-unreadable' }
    }
    if (!existsSync(targetPath)) return { state: 'refused', code: 'excel-source-missing' }
    const bytes = readBoundedFile(targetPath)
    if (bytes === null) return { state: 'refused', code: 'excel-source-unreadable' }
    const parsed = readXlsxWorkbook(bytes)
    if (parsed.state !== 'read') return { state: 'unsupported', code: parsed.code, side: 'original' }

    const MAX_ROWS = 80
    const MAX_COLS = 20
    const sheets: ExcelWorkbookPreviewSheet[] = parsed.sheets.map((sheet) => {
      const colIndexes = new Set<number>()
      const byRow = new Map<number, Map<string, ExcelWorkbookPreviewCell>>()
      for (const [ref, cell] of sheet.cells) {
        const pos = cellPosition(ref)
        if (pos === null) continue
        colIndexes.add(pos.column)
        let rowCells = byRow.get(pos.row)
        if (rowCells === undefined) { rowCells = new Map(); byRow.set(pos.row, rowCells) }
        rowCells.set(indexToColRef(pos.column), { value: cell.value, formula: cell.formula })
      }
      const sortedCols = [...colIndexes].sort((a, b) => a - b)
      const sortedRowNums = [...byRow.keys()].sort((a, b) => a - b)
      const columns = sortedCols.slice(0, MAX_COLS).map(indexToColRef)
      const rows: ExcelWorkbookPreviewRow[] = sortedRowNums.slice(0, MAX_ROWS).map((rowNumber) => {
        const rowMap = byRow.get(rowNumber)!
        const cells: Record<string, ExcelWorkbookPreviewCell> = {}
        for (const col of columns) {
          const hit = rowMap.get(col)
          if (hit !== undefined) cells[col] = hit
        }
        return { rowNumber, cells }
      })
      return { name: sheet.name, columns, rows, truncated: sortedCols.length > MAX_COLS || sortedRowNums.length > MAX_ROWS }
    })
    return {
      state: 'workbook-preview',
      workbook: { path: relative, fileName: relative.split('/').at(-1) ?? relative, sha256: sha256OfBytes(bytes), bytes: bytes.length, sheets },
    }
  }

  const rollbackWritebackSnapshot = (snapshotId: string, rollbackOptions?: ExcelRollbackOptions): ExcelRollbackOutcome => {
    const ledgerView = readLedgerRecords()
    if (ledgerView.state === 'corrupt') return { state: 'refused', code: 'ledger-corrupt' }
    const records = [...(ledgerView.state === 'read' ? ledgerView.records : [])]
    const index = records.findIndex((entry) => entry.reviewId === snapshotId)
    if (index === -1) return { state: 'refused', code: 'excel-snapshot-missing' }
    const record = records[index]!
    if (record.pending === true) return { state: 'refused', code: 'excel-snapshot-pending' }
    const snapshot = recordToSnapshot(record)
    if (snapshot === null) return { state: 'refused', code: 'excel-snapshot-invalid' }
    if (rollbackOptions?.admittedMatterRef !== undefined && snapshot.matterRef !== rollbackOptions.admittedMatterRef) {
      return { state: 'refused', code: 'excel-matter-mismatch' }
    }
    if (snapshot.undoState === 'restored') return { state: 'refused', code: 'excel-snapshot-already-restored' }

    const canonicalRoot = canonicalWorkspaceOfRecord(record, snapshot.reviewId)
    if (canonicalRoot === null) return { state: 'refused', code: 'excel-workspace-untrusted' }
    if (rollbackOptions?.workspaceRoot !== undefined) {
      const candidateRoot = checkSafePath(rollbackOptions.workspaceRoot, { allowedRoots: [rollbackOptions.workspaceRoot] })
      if (!candidateRoot.ok || candidateRoot.canonical !== canonicalRoot) return { state: 'refused', code: 'excel-workspace-untrusted' }
    }

    let backupPath: string
    let targetPath: string
    try {
      backupPath = assertSafePath(join(backupDir, snapshot.backupFileName), { allowedRoots: [options.dataRoot] })
      targetPath = assertSafePath(join(canonicalRoot, snapshot.path), { allowedRoots: [canonicalRoot] })
    } catch { return { state: 'refused', code: 'excel-source-outside-workspace' } }

    // Excel keeps a `~$<basename>` companion lock while a workbook is open; refuse before locking.
    const excelOwnerLockPath = join(dirname(targetPath), `~$${basename(targetPath)}`)
    if (pathEntryExists(excelOwnerLockPath)) {
      return { state: 'refused', code: 'excel-file-open-in-excel' }
    }

    const lockPath = join(dirname(targetPath), `${basename(targetPath)}.sage-writeback.lock`)
    const lock = acquireWritebackLock(lockPath, canonicalRoot)
    if (!lock.ok) return { state: 'refused', code: lock.code }
    try {
      if (!existsSync(backupPath)) return { state: 'refused', code: 'backup-missing' }
      const backupBytes = readBoundedFile(backupPath)
      if (backupBytes === null || sha256OfBytes(backupBytes) !== snapshot.originalSha256) return { state: 'refused', code: 'backup-corrupted' }

      try {
        if (existsSync(targetPath) && lstatSync(targetPath).isSymbolicLink()) return { state: 'refused', code: 'excel-source-symlink' }
      } catch { return { state: 'refused', code: 'excel-rollback-failed' } }

      const currentTargetBytes = existsSync(targetPath) ? readBoundedFile(targetPath) : null
      const currentDiskSha256 = currentTargetBytes === null ? null : sha256OfBytes(currentTargetBytes)
      let conflictBackupFileName: string | null = null
      if (currentDiskSha256 !== snapshot.draftSha256) {
        if (rollbackOptions?.forceOverwriteConflict !== true) {
          return {
            state: 'conflict', code: 'excel-rollback-target-modified',
            snapshotId: snapshot.reviewId, path: snapshot.path,
            expectedAfterSha256: snapshot.draftSha256, currentDiskSha256,
          }
        }
        if (currentTargetBytes !== null) {
          const nextConflictName = `${snapshot.reviewId}.conflict-${randomUUID()}.xlsx`
          try {
            mkdirSync(backupDir, { recursive: true, mode: 0o700 })
            const conflictBackupPath = assertSafePath(join(backupDir, nextConflictName), { allowedRoots: [options.dataRoot] })
            if (!writeAtomicBytes0600(conflictBackupPath, currentTargetBytes).ok) return { state: 'refused', code: 'excel-backup-failed' }
            conflictBackupFileName = nextConflictName
          } catch { return { state: 'refused', code: 'excel-backup-failed' } }
        }
      }

      const lifecycleRevisionId = readLifecycleRevision(snapshot.matterRef)
      const replaceOutcome = atomicReplace0600(targetPath, canonicalRoot, backupBytes)
      if (replaceOutcome !== 'ok') {
        return {
          state: 'refused',
          code: replaceOutcome === 'busy' ? 'excel-file-open-in-excel' : 'excel-rollback-failed',
        }
      }

      const restoredBytes = readBoundedFile(targetPath)
      if (restoredBytes === null || sha256OfBytes(restoredBytes) !== snapshot.originalSha256 || !restoredBytes.equals(backupBytes)) {
        return { state: 'refused', code: 'excel-rollback-verification-failed' }
      }

      const restoredAt = now()
      const binding = bindLifecycle(snapshot.reviewId, 'rollback', restoredAt, lifecycleRevisionId)
      records[index] = {
        ...record, undoState: 'restored', restoredAt,
        ...(binding === undefined ? {} : { lifecycle: { ...(isRecord(record.lifecycle) ? record.lifecycle : {}), rollback: binding } }),
        ...(conflictBackupFileName === null ? {} : { conflictBackupFileName, overwrittenDiskSha256: currentDiskSha256 }),
      }
      const ledger = writeLedgerRecords(records)
      const ledgerOutcome: 'recorded' | 'unavailable' = ledger === 'recorded' ? 'recorded' : 'unavailable'
      return {
        state: 'undone', reviewId: snapshot.reviewId, snapshotId: snapshot.reviewId, path: snapshot.path,
        restoredSha256: snapshot.originalSha256, receiptRef: `xlsx-undo-${randomUUID()}`, restoredAt,
        ...(conflictBackupFileName === null ? {} : { conflictBackupFileName }),
        ...(ledgerOutcome === 'unavailable' || options.lifecycle !== undefined ? { ledger: ledgerOutcome } : {}),
        ...(options.lifecycle === undefined ? {} : { canonical: ledgerOutcome === 'recorded' && binding?.revisionId !== undefined
          ? retryLifecycle(snapshot.reviewId, 'rollback', snapshot.matterRef) : { kind: 'pending' as const } }),
      }
    } finally {
      lock.release()
    }
  }

  const rollback = (reviewId: string, admittedMatterRef?: string): ExcelRollbackOutcome => (
    rollbackWritebackSnapshot(reviewId, admittedMatterRef === undefined ? undefined : { admittedMatterRef })
  )

  return {
    prepare, read, confirm, discard, listSnapshots, listWorkspaceSnapshots,
    readSnapshotDiff, previewWorkbook, rollbackWritebackSnapshot, rollback, retryLifecycle, isKnownWorkspaceRoot,
  }
}

/** ADR-style witness used by the receipt and tests: the original file's bytes before a confirm
 *  are the exact bytes the review read. Exported so a negative test never re-implements it. */
export function reviewSourceDigest(originalPath: string, workspaceRoot: string): string | null {
  try {
    const safe = assertSafePath(originalPath, { allowedRoots: [workspaceRoot] })
    const bytes = readBoundedFile(safe)
    return bytes === null ? null : sha256OfBytes(bytes)
  } catch {
    return null
  }
}
