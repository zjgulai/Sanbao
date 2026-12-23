/**
 * Formula-Preserving Spreadsheet Patcher & Financial Delta Review (`SAGE-W3-01`, `ADR-0668`).
 *
 * Enforces hard formula-lineage protection (`ERR_FORMULA_CELL_PROTECTED`), patches only upstream
 * input cells via lossless `fflate` OOXML round-trip, recalculates derived cached `<v>` values and
 * KPI deltas, backs up original `.xlsx` bytes under `$SAGE_ROOT/matters/<matterId>/artifact-versions/`,
 * and atomically replaces the target workbook via `tmp + fsync + rename`.
 */
import { randomUUID } from 'node:crypto'
import {
  chmodSync, closeSync, fsyncSync, lstatSync, mkdirSync,
  openSync, readFileSync, renameSync, rmSync, writeSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

import { writeAtomicBytes0600 } from '../../persistence/atomic-json-store.js'
import { sha256Hex } from '../../profile/digest.js'
import { assertInsideRoot } from '../security/artifact-receipt.js'
import { colRefToIndex, decodeXmlEntities, indexToColRef, readXlsxWorkbook, resolveXlsxSheets } from './ooxml.js'
import {
  SPREADSHEET_CELL_REF_RE, buildSpreadsheetKpiDelta, evaluateSpreadsheetFormula, parseSpreadsheetNum,
  type SpreadsheetFinancialKpiDelta, type SpreadsheetRecalculatedCell,
} from './spreadsheet-formula-eval.js'

export type { SpreadsheetFinancialKpiDelta, SpreadsheetRecalculatedCell }
export { evaluateSpreadsheetFormula }

export interface SpreadsheetPatchOp {
  readonly sheet: string
  readonly cellRef: string
  readonly nextValue: number | string | boolean
  readonly reason: string
}

export interface SpreadsheetPatchOptions {
  readonly allowFormulaOverride?: boolean | undefined
}

export interface FormulaProtectedCell {
  readonly sheet: string
  readonly cellRef: string
  readonly formula: string
}

export interface SpreadsheetUpdatedInputCell {
  readonly sheet: string
  readonly cellRef: string
  readonly previousValue: string
  readonly nextValue: string
  readonly reason: string
}

export type SpreadsheetPatchBytesOutcome =
  | { readonly ok: false; readonly code: 'ERR_FORMULA_CELL_PROTECTED' | 'ERR_INVALID_SPREADSHEET_PATCH' | 'ERR_XLSX_UNSUPPORTED'; readonly protectedCells: readonly FormulaProtectedCell[]; readonly guidanceZh: string }
  | { readonly ok: true; readonly bytes: Buffer; readonly updatedCells: readonly SpreadsheetUpdatedInputCell[]; readonly recalculatedFormulas: readonly SpreadsheetRecalculatedCell[]; readonly kpiDelta: SpreadsheetFinancialKpiDelta }

export type SpreadsheetWritebackOutcome =
  | Extract<SpreadsheetPatchBytesOutcome, { readonly ok: false }>
  | { readonly ok: false; readonly code: 'ERR_SPREADSHEET_WRITEBACK_FAILED'; readonly protectedCells: readonly FormulaProtectedCell[]; readonly guidanceZh: string }
  | {
    readonly ok: true; readonly targetPath: string; readonly backupPath: string
    readonly originalSha256: string; readonly patchedSha256: string; readonly bytes: Buffer
    readonly updatedCells: readonly SpreadsheetUpdatedInputCell[]
    readonly recalculatedFormulas: readonly SpreadsheetRecalculatedCell[]
    readonly kpiDelta: SpreadsheetFinancialKpiDelta
  }

const SAFE_SEGMENT_RE = /^[A-Za-z0-9._-]+$/u
const escapeXml = (s: string): string =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

function inspectRawFormulaTags(sheetXml: string): ReadonlyMap<string, string> {
  const formulas = new Map<string, string>()
  const rowRe = /<row\b([^>]*)>([\s\S]*?)<\/row>/gu
  let rowFallback = 0
  for (let rm: RegExpExecArray | null; (rm = rowRe.exec(sheetXml)) !== null;) {
    const rAttr = /\br="(\d+)"/u.exec(rm[1]!)
    const rowNum = rAttr !== null ? Number.parseInt(rAttr[1]!, 10) : rowFallback + 1
    rowFallback = rowNum
    let colFallback = 0
    const cellRe = /<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/gu
    for (let cm: RegExpExecArray | null; (cm = cellRe.exec(rm[2]!)) !== null;) {
      const refAttr = /\br="([^"]+)"/u.exec(cm[1]!)?.[1] ?? null
      const colIdx = refAttr === null ? colFallback : colRefToIndex(refAttr)
      if (colIdx < 0) continue
      colFallback = colIdx + 1
      const cellRef = (refAttr ?? `${indexToColRef(colIdx)}${String(rowNum)}`).toUpperCase()
      const body = cm[2] ?? ''
      const fFull = /<f\b[^>]*>([\s\S]*?)<\/f>/u.exec(body)
      if (fFull !== null) {
        const inner = decodeXmlEntities(fFull[1]!).trim()
        formulas.set(cellRef, inner === '' ? '=SHARED_FORMULA' : (inner.startsWith('=') ? inner : `=${inner}`))
      } else if (/<f\b[^>]*\/>/u.test(body)) {
        formulas.set(cellRef, '=SHARED_FORMULA')
      }
    }
  }
  return formulas
}

function renderInputCellXml(cellRef: string, styleIdx: string | null, val: number | string | boolean): string {
  const sAttr = styleIdx === null ? '' : ` s="${styleIdx}"`
  if (typeof val === 'number') return `<c r="${cellRef}"${sAttr}><v>${String(val)}</v></c>`
  if (typeof val === 'boolean') return `<c r="${cellRef}"${sAttr} t="b"><v>${val ? '1' : '0'}</v></c>`
  return `<c r="${cellRef}"${sAttr} t="inlineStr"><is><t xml:space="preserve">${escapeXml(val)}</t></is></c>`
}

function patchWorksheetXml(
  xml: string,
  inputs: ReadonlyMap<string, number | string | boolean>,
  formulaCaches: ReadonlyMap<string, number>,
): string {
  const inputsByRow = new Map<number, Map<string, number | string | boolean>>()
  for (const [ref, v] of inputs) {
    const r = Number.parseInt(SPREADSHEET_CELL_REF_RE.exec(ref)![2]!, 10)
    if (!inputsByRow.has(r)) inputsByRow.set(r, new Map())
    inputsByRow.get(r)!.set(ref, v)
  }
  const seenRows = new Set<number>()
  let rowFallback = 0
  let patched = xml.replace(/<row\b([^>]*)>([\s\S]*?)<\/row>/gu, (fullRow, rowAttrs: string, rowBody: string) => {
    const rAttr = /\br="(\d+)"/u.exec(rowAttrs)
    const rowNum = rAttr !== null ? Number.parseInt(rAttr[1]!, 10) : rowFallback + 1
    rowFallback = rowNum
    seenRows.add(rowNum)
    const rowInputs = new Map(inputsByRow.get(rowNum) ?? [])
    const hasCache = [...formulaCaches.keys()].some((ref) => Number.parseInt(SPREADSHEET_CELL_REF_RE.exec(ref)![2]!, 10) === rowNum)
    if (rowInputs.size === 0 && !hasCache) return fullRow
    const entries: Array<{ col: number; xml: string }> = []
    let colFallback = 0
    const cellRe = /<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/gu
    for (let cm: RegExpExecArray | null; (cm = cellRe.exec(rowBody)) !== null;) {
      const attrs = cm[1]!
      const body = cm[2] ?? ''
      const refAttr = /\br="([^"]+)"/u.exec(attrs)?.[1] ?? null
      const col = refAttr === null ? colFallback : colRefToIndex(refAttr)
      if (col < 0) continue
      colFallback = col + 1
      const ref = (refAttr ?? `${indexToColRef(col)}${String(rowNum)}`).toUpperCase()
      const styleIdx = /\bs="([^"]*)"/u.exec(attrs)?.[1] ?? null
      if (rowInputs.has(ref)) {
        entries.push({ col, xml: renderInputCellXml(ref, styleIdx, rowInputs.get(ref)!) })
        rowInputs.delete(ref)
      } else if (formulaCaches.has(ref)) {
        const cached = String(formulaCaches.get(ref)!)
        const cleanAttrs = attrs.replace(/\s+\bt="(?:s|str|e|inlineStr)"/gu, '')
        const nextBody = /<v\b[^>]*>[\s\S]*?<\/v>/u.test(body)
          ? body.replace(/<v\b[^>]*>[\s\S]*?<\/v>/u, `<v>${cached}</v>`)
          : `${body}<v>${cached}</v>`
        entries.push({ col, xml: `<c${cleanAttrs}>${nextBody}</c>` })
      } else {
        entries.push({ col, xml: cm[0] })
      }
    }
    for (const [ref, v] of rowInputs) entries.push({ col: colRefToIndex(ref), xml: renderInputCellXml(ref, null, v) })
    entries.sort((a, b) => a.col - b.col)
    return `<row${rowAttrs}>${entries.map((e) => e.xml).join('')}</row>`
  })
  const missingRows = [...inputsByRow.entries()].filter(([r]) => !seenRows.has(r)).sort((a, b) => a[0] - b[0])
  if (missingRows.length > 0) {
    const added = missingRows.map(([r, map]) => {
      const cells = [...map.entries()].sort((a, b) => colRefToIndex(a[0]) - colRefToIndex(b[0]))
        .map(([ref, v]) => renderInputCellXml(ref, null, v)).join('')
      return `<row r="${String(r)}">${cells}</row>`
    }).join('')
    patched = patched.includes('</sheetData>')
      ? patched.replace('</sheetData>', `${added}</sheetData>`)
      : patched.replace(/<sheetData\s*\/>/u, `<sheetData>${added}</sheetData>`)
  }
  return patched
}

export function patchSpreadsheetBytes(
  xlsxBytes: Uint8Array,
  ops: readonly SpreadsheetPatchOp[],
  options: SpreadsheetPatchOptions = {},
): SpreadsheetPatchBytesOutcome {
  if (ops.length === 0) {
    return { ok: false, code: 'ERR_INVALID_SPREADSHEET_PATCH', protectedCells: [], guidanceZh: '补丁操作列表不能为空。' }
  }
  const sourceBuffer = Buffer.isBuffer(xlsxBytes) ? xlsxBytes : Buffer.from(xlsxBytes)
  const parsedBefore = readXlsxWorkbook(sourceBuffer)
  if (parsedBefore.state !== 'read') {
    return { ok: false, code: 'ERR_XLSX_UNSUPPORTED', protectedCells: [], guidanceZh: `工作簿无法解析（${parsedBefore.code}）。` }
  }
  const archive = unzipSync(xlsxBytes)
  const resolvedSheets = resolveXlsxSheets(archive)
  const rawFormulaBySheet = new Map<string, ReadonlyMap<string, string>>()
  for (const entry of resolvedSheets) {
    rawFormulaBySheet.set(entry.name, inspectRawFormulaTags(strFromU8(archive[entry.path]!)))
  }

  const protectedCells: FormulaProtectedCell[] = []
  for (const op of ops) {
    const ref = op.cellRef.trim().toUpperCase()
    if (!SPREADSHEET_CELL_REF_RE.test(ref) || !resolvedSheets.some((s) => s.name === op.sheet)) {
      return { ok: false, code: 'ERR_INVALID_SPREADSHEET_PATCH', protectedCells: [], guidanceZh: `无效工作表或单元格坐标：${op.sheet}!${op.cellRef}` }
    }
    const parsedCell = parsedBefore.sheets.find((s) => s.name === op.sheet)?.cells.get(ref)
    const rawFormula = rawFormulaBySheet.get(op.sheet)?.get(ref) ?? null
    const formulaText = rawFormula ?? (parsedCell?.formula !== null && parsedCell?.formula !== undefined ? `=${parsedCell.formula}` : null)
    if (formulaText !== null && options.allowFormulaOverride !== true) {
      protectedCells.push({ sheet: op.sheet, cellRef: ref, formula: formulaText })
    }
  }
  if (protectedCells.length > 0) {
    return {
      ok: false,
      code: 'ERR_FORMULA_CELL_PROTECTED',
      protectedCells,
      guidanceZh: '目标单元格包含受保护的计算公式，禁止直接覆盖静态数值；请改为修改上游输入参数单元格（如采购成本、运费或售价）。',
    }
  }

  const values = new Map<string, Map<string, number | string | boolean>>()
  const formulas = new Map<string, Map<string, string>>()
  for (const sheet of parsedBefore.sheets) {
    const vMap = new Map<string, number | string | boolean>()
    const fMap = new Map<string, string>()
    for (const [ref, cell] of sheet.cells) {
      const n = parseSpreadsheetNum(cell.value)
      vMap.set(ref, n !== null && /^-?\d+(?:\.\d+)?$/u.test(cell.value.trim()) ? n : cell.value)
      if (cell.formula !== null) fMap.set(ref, cell.formula)
    }
    values.set(sheet.name, vMap)
    formulas.set(sheet.name, fMap)
  }

  const inputsBySheet = new Map<string, Map<string, number | string | boolean>>()
  const updatedCells: SpreadsheetUpdatedInputCell[] = []
  for (const op of ops) {
    const ref = op.cellRef.trim().toUpperCase()
    const prev = parsedBefore.sheets.find((s) => s.name === op.sheet)?.cells.get(ref)?.value ?? ''
    values.get(op.sheet)!.set(ref, op.nextValue)
    if (options.allowFormulaOverride === true) formulas.get(op.sheet)?.delete(ref)
    if (!inputsBySheet.has(op.sheet)) inputsBySheet.set(op.sheet, new Map())
    inputsBySheet.get(op.sheet)!.set(ref, op.nextValue)
    updatedCells.push({ sheet: op.sheet, cellRef: ref, previousValue: prev, nextValue: String(op.nextValue), reason: op.reason })
  }

  const formulaCachesBySheet = new Map<string, Map<string, number>>()
  // Converge dependency chains up to 16 passes; stop early once every cached value is stable.
  for (let pass = 0; pass < 16; pass += 1) {
    let changed = false
    for (const [sheetName, fMap] of formulas) {
      const sheetValues = values.get(sheetName)!
      for (const [ref, expr] of fMap) {
        const evaluated = evaluateSpreadsheetFormula(expr, sheetName, values)
        if (evaluated !== null) {
          if (sheetValues.get(ref) !== evaluated) changed = true
          sheetValues.set(ref, evaluated)
          if (!formulaCachesBySheet.has(sheetName)) formulaCachesBySheet.set(sheetName, new Map())
          formulaCachesBySheet.get(sheetName)!.set(ref, evaluated)
        }
      }
    }
    if (!changed) break
  }

  const recalculatedFormulas: SpreadsheetRecalculatedCell[] = []
  for (const [sheetName, cacheMap] of formulaCachesBySheet) {
    for (const [ref, nextNum] of cacheMap) {
      const prev = parsedBefore.sheets.find((s) => s.name === sheetName)?.cells.get(ref)?.value ?? ''
      if (prev !== String(nextNum)) {
        recalculatedFormulas.push({
          sheet: sheetName, cellRef: ref, formula: `=${formulas.get(sheetName)!.get(ref)!}`,
          previousValue: prev, nextValue: String(nextNum),
        })
      }
    }
  }

  const nextArchive: Record<string, Uint8Array> = { ...archive }
  for (const entry of resolvedSheets) {
    const sheetInputs = inputsBySheet.get(entry.name) ?? new Map()
    const sheetCaches = formulaCachesBySheet.get(entry.name) ?? new Map()
    if (sheetInputs.size > 0 || sheetCaches.size > 0) {
      nextArchive[entry.path] = strToU8(patchWorksheetXml(strFromU8(archive[entry.path]!), sheetInputs, sheetCaches))
    }
  }
  if (nextArchive['xl/workbook.xml'] !== undefined) {
    const wbXml = strFromU8(nextArchive['xl/workbook.xml'])
    const withCalc = /<calcPr\b[^>]*\/>/u.test(wbXml)
      ? wbXml.replace(/<calcPr\b([^>]*)\/>/u, (_, a: string) => `<calcPr${a.replace(/\s*\bfullCalcOnLoad="[^"]*"/gu, '')} fullCalcOnLoad="1"/>`)
      : wbXml.replace('</workbook>', '<calcPr fullCalcOnLoad="1"/></workbook>')
    nextArchive['xl/workbook.xml'] = strToU8(withCalc)
  }

  const outBytes = Buffer.from(zipSync(nextArchive))
  const parsedAfter = readXlsxWorkbook(outBytes)
  const afterSheets = parsedAfter.state === 'read' ? parsedAfter.sheets : parsedBefore.sheets
  return {
    ok: true,
    bytes: outBytes,
    updatedCells,
    recalculatedFormulas,
    kpiDelta: buildSpreadsheetKpiDelta(parsedBefore.sheets, afterSheets, recalculatedFormulas, updatedCells.length),
  }
}

export function applyVerifiedSpreadsheetPatch(input: {
  readonly sageRoot: string
  readonly workspaceRoot: string
  readonly matterId: string
  readonly targetPath: string
  readonly ops: readonly SpreadsheetPatchOp[]
  readonly allowFormulaOverride?: boolean
  readonly now?: () => Date
}): SpreadsheetWritebackOutcome {
  if (!SAFE_SEGMENT_RE.test(input.matterId)) {
    return { ok: false, code: 'ERR_INVALID_SPREADSHEET_PATCH', protectedCells: [], guidanceZh: '事项标识格式非法。' }
  }
  let canonicalTarget: string
  try {
    const candidate = isAbsolute(input.targetPath) ? input.targetPath : resolve(input.workspaceRoot, input.targetPath)
    canonicalTarget = assertInsideRoot(input.workspaceRoot, candidate)
    const st = lstatSync(canonicalTarget)
    if (st.isSymbolicLink() || !st.isFile()) {
      return { ok: false, code: 'ERR_SPREADSHEET_WRITEBACK_FAILED', protectedCells: [], guidanceZh: '目标表格不存在或为非法符号链接。' }
    }
  } catch {
    return { ok: false, code: 'ERR_SPREADSHEET_WRITEBACK_FAILED', protectedCells: [], guidanceZh: '目标表格路径越出授权工作区。' }
  }

  const originalBytes = readFileSync(canonicalTarget)
  const patched = patchSpreadsheetBytes(originalBytes, input.ops, { allowFormulaOverride: input.allowFormulaOverride })
  if (!patched.ok) return patched

  const originalSha256 = sha256Hex(originalBytes)
  const patchedSha256 = sha256Hex(patched.bytes)
  const ts = (input.now?.() ?? new Date()).toISOString().replace(/[-:.]/gu, '')
  const safeName = basename(canonicalTarget).replace(/[^A-Za-z0-9._-]/gu, '_')

  let backupPath: string
  try {
    const versionsDir = assertInsideRoot(input.sageRoot, join(input.sageRoot, 'matters', input.matterId, 'artifact-versions'))
    mkdirSync(versionsDir, { recursive: true, mode: 0o700 })
    chmodSync(versionsDir, 0o700)
    backupPath = assertInsideRoot(input.sageRoot, join(versionsDir, `${ts}_${originalSha256.slice(0, 12)}_${safeName}`))
    if (!writeAtomicBytes0600(backupPath, originalBytes).ok) {
      return { ok: false, code: 'ERR_SPREADSHEET_WRITEBACK_FAILED', protectedCells: [], guidanceZh: '原始版本快照备份失败，已中止写入。' }
    }
    chmodSync(backupPath, 0o600)
  } catch {
    return { ok: false, code: 'ERR_SPREADSHEET_WRITEBACK_FAILED', protectedCells: [], guidanceZh: '备份目录越出数据根安全边界。' }
  }

  const tempPath = `${canonicalTarget}.${randomUUID()}.tmp`
  try {
    const fd = openSync(tempPath, 'wx', 0o600)
    try { writeSync(fd, patched.bytes); fsyncSync(fd) } finally { closeSync(fd) }
    renameSync(tempPath, canonicalTarget)
    try {
      const dirFd = openSync(dirname(canonicalTarget), 'r')
      try { fsyncSync(dirFd) } finally { closeSync(dirFd) }
    } catch { /* platform directory fsync optional */ }
  } catch {
    try { rmSync(tempPath, { force: true }) } catch { /* cleanup best-effort */ }
    return { ok: false, code: 'ERR_SPREADSHEET_WRITEBACK_FAILED', protectedCells: [], guidanceZh: '原子替换目标表格失败。' }
  }

  return {
    ok: true, targetPath: canonicalTarget, backupPath, originalSha256, patchedSha256,
    bytes: patched.bytes, updatedCells: patched.updatedCells,
    recalculatedFormulas: patched.recalculatedFormulas, kpiDelta: patched.kpiDelta,
  }
}
