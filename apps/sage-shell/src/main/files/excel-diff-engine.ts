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
  existsSync,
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
import { dirname, isAbsolute, join } from 'node:path'

import type {
  ExcelCellChange,
  ExcelCellChangeType,
  ExcelDiffConfirmOutcome,
  ExcelDiffDiscardOutcome,
  ExcelDiffOpenOutcome,
  ExcelDiffReadOutcome,
  ExcelDiffReviewView,
  ExcelRedlineRow,
  ExcelRedlineState,
} from '../../appservice/contracts.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import { loadPersistedArray, savePersistedArray } from '../../persistence/atomic-json-store.js'
import { assertSafePath, PathJailError } from '../security/path-jail.js'
import { patchSpreadsheetBytes, type SpreadsheetPatchOp } from './formula-preserving-patcher.js'
import { colRefToIndex, indexToColRef, readXlsxWorkbook, type XlsxCell, type XlsxSheet } from './ooxml.js'

const MAX_SOURCE_BYTES = 32 * 1024 * 1024
const MAX_CHANGES = 2000
const MAX_LEDGER_RECORDS = 512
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
  readonly expiresAt: number
  readonly view: ExcelDiffReviewView
}

export interface ExcelDiffEngine {
  readonly prepare: (request: ExcelDiffPrepareRequest) => ExcelDiffOpenOutcome
  readonly read: (reviewId: string) => ExcelDiffReadOutcome
  readonly confirm: (reviewId: string, admittedMatterRef?: string) => ExcelDiffConfirmOutcome
  readonly discard: (reviewId: string) => ExcelDiffDiscardOutcome
}

export interface ExcelDiffEngineOptions {
  readonly dataRoot: string
  readonly now?: () => string
  readonly ledgerPath?: string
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

function deterministicCellDeltaText(oldValue: string | null, newValue: string | null): string | undefined {
  if (oldValue === null || newValue === null) return undefined
  const prevPct = oldValue.trim().endsWith('%')
  const nextPct = newValue.trim().endsWith('%')
  if (prevPct !== nextPct) return undefined
  const prev = numericValue(oldValue)
  const next = numericValue(newValue)
  if (prev === null || next === null) return undefined
  const diff = next - prev
  if (Math.abs(diff) < 1e-9) return '0'
  const sign = diff > 0 ? '+' : '−'
  const magNum = Math.abs(diff)
  const magStr = Number.isInteger(magNum) ? String(magNum) : magNum.toFixed(2).replace(/\.?0+$/u, '')
  const mag = prevPct ? `${sign}${magStr}pp` : `${sign}${magStr}`
  if (prev === 0) return mag
  const pct = (diff / Math.abs(prev)) * 100
  return `${mag} (${pct > 0 ? '+' : '−'}${Math.abs(pct).toFixed(1)}%)`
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

  const appendLedger = (record: Readonly<Record<string, unknown>>): 'recorded' | 'unavailable' => {
    try {
      mkdirSync(dirname(ledgerPath), { recursive: true, mode: 0o700 })
      const safe = assertSafePath(ledgerPath, { allowedRoots: [options.dataRoot] })
      const records = loadPersistedArray<Record<string, unknown>>(safe, 'records')
      records.push(record)
      return savePersistedArray(safe, 'records', records.slice(-MAX_LEDGER_RECORDS)).ok ? 'recorded' : 'unavailable'
    } catch {
      return 'unavailable'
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

    const originalBytes = readBoundedFile(originalPath)
    if (originalBytes === null) return refuse('excel-source-unreadable')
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

  const confirm = (reviewId: string, admittedMatterRef?: string): ExcelDiffConfirmOutcome => {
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

    const draftBytes = readBoundedFile(draftPath)
    if (draftBytes === null) return { state: 'refused', code: 'excel-draft-unreadable' }
    if (sha256OfBytes(draftBytes) !== review.draftSha256) return { state: 'refused', code: 'excel-draft-tampered' }

    const originalBytes = readBoundedFile(originalPath)
    if (originalBytes === null) return { state: 'refused', code: 'excel-original-unreadable' }
    if (sha256OfBytes(originalBytes) !== review.originalSha256) return { state: 'refused', code: 'excel-original-changed' }

    try {
      if (lstatSync(originalPath).isSymbolicLink()) return { state: 'refused', code: 'excel-source-symlink' }
    } catch {
      return { state: 'refused', code: 'excel-original-unreadable' }
    }

    const originalRead = readXlsxWorkbook(originalBytes)
    const draftRead = readXlsxWorkbook(draftBytes)
    if (originalRead.state !== 'read' || draftRead.state !== 'read') {
      return { state: 'refused', code: 'excel-formula-guard-unreadable' }
    }
    const guardOps = collectFormulaGuardOps(originalRead.sheets, draftRead.sheets)
    const formulaGuard = guardOps.length === 0
      ? null
      : patchSpreadsheetBytes(originalBytes, guardOps)
    if (formulaGuard !== null && !formulaGuard.ok) {
      return {
        state: 'refused',
        code: formulaGuard.code === 'ERR_FORMULA_CELL_PROTECTED' ? formulaGuard.code : 'excel-formula-guard-failed',
      }
    }

    const tempPath = `${originalPath}.${randomUUID()}.tmp`
    try {
      const fd = openSync(tempPath, 'wx', 0o600)
      try {
        writeSync(fd, draftBytes)
        fsyncSync(fd)
      } finally {
        closeSync(fd)
      }
      renameSync(tempPath, originalPath)
    } catch {
      try { rmSync(tempPath, { force: true }) } catch { /* best-effort */ }
      return { state: 'refused', code: 'excel-write-failed' }
    }

    let mode = '0600'
    try {
      if ((statSync(originalPath).mode & 0o777) !== 0o600) mode = 'unverified'
    } catch {
      mode = 'unverified'
    }
    // Best-effort directory fsync: the rename is already atomic; this only improves durability.
    try {
      const dirFd = openSync(dirname(originalPath), 'r')
      try { fsyncSync(dirFd) } finally { closeSync(dirFd) }
    } catch { /* platform may not allow opening a directory */ }

    const writtenAt = now()
    const ledger = appendLedger({
      at: writtenAt,
      reviewId,
      matterRef: review.matterRef,
      path: review.view.path,
      originalSha256: review.originalSha256,
      draftSha256: review.draftSha256,
      bytes: review.draftBytes,
      changes: review.view.changes.length,
      redlineWarnings: review.view.redlines.filter((row) => row.state === 'warn' || row.state === 'danger').length,
      formulaPreserved: true,
      formulaGuard: formulaGuard === null ? 'no-static-write' : 'passed',
      recalculatedFormulas: formulaGuard === null ? 0 : formulaGuard.recalculatedFormulas.length,
      mode,
    })
    return {
      state: 'written',
      receiptRef: `xlsx-${randomUUID()}`,
      revisionId: ledger === 'recorded' ? `rev-${review.draftSha256.replace(/^sha256:/u, '').slice(0, 12)}` : null,
      draftSha256: review.draftSha256,
      writtenAt,
      ledger,
    }
  }

  return { prepare, read, confirm, discard }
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
