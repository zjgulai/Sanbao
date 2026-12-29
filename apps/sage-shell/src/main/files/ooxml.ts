/** T-W3-04: the one bounded OOXML reader for spreadsheet deliverables.
 *
 * The repository already shipped a text-extraction reader in
 * `main/knowledge/document-parser.ts` (fflate + the same sheet/shared-string walk). This module
 * lifts those helpers into one home and adds the cell facts a diff needs: the exact cell
 * reference and the formula text. Callers that only want text keep using the document parser;
 * the Excel review reads this module so both paths agree on sheet resolution and XML decoding.
 *
 * Honest limits, stated in the return value:
 * - an OLE (encrypted) container is `xlsx-encrypted`, never a guessed table;
 * - a zip without the spreadsheet parts is `xlsx-not-ooxml` / `xlsx-no-sheets`;
 * - oversized entries are refused (`xlsx-too-large`) before decompression is unbounded;
 * - a shared-formula follower carries no formula text in the OOXML cell. Its cached value is
 *   still compared; the missing formula is reported as `null`, never invented.
 */
import { closeSync, constants, lstatSync, openSync, readFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'

export type XlsxReadFailure =
  | 'xlsx-encrypted'
  | 'xlsx-not-ooxml'
  | 'xlsx-unreadable'
  | 'xlsx-too-large'
  | 'xlsx-no-sheets'

export interface XlsxCell {
  /** The stored value text: shared string resolved, booleans as TRUE/FALSE, numbers as written. */
  readonly value: string
  /** Formula text without the leading `=`; `null` when the cell has no normal formula. */
  readonly formula: string | null
}

export interface XlsxSheet {
  readonly name: string
  readonly cells: ReadonlyMap<string, XlsxCell>
}

export type XlsxRead =
  | { readonly state: 'read'; readonly sheets: readonly XlsxSheet[]; readonly cellCount: number }
  | { readonly state: 'unsupported'; readonly code: XlsxReadFailure }

const MAX_ENTRY_BYTES = 16 * 1024 * 1024
const MAX_TOTAL_BYTES = 64 * 1024 * 1024
const MAX_CELLS = 200_000
const XLSX_ENTRY = /^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/u
const OLE_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] as const

export function decodeXmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-fA-F]+);/gu, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/gu, (_, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&')
}

export function colRefToIndex(cellRef: string): number {
  const lettersMatch = /^([A-Za-z]+)/u.exec(cellRef)
  if (lettersMatch === null) return -1
  let col = 0
  const letters = lettersMatch[1]!.toUpperCase()
  for (let i = 0; i < letters.length; i += 1) {
    col = col * 26 + (letters.charCodeAt(i) - 64)
  }
  return col - 1
}

/** The inverse of `colRefToIndex`, used only when a cell omits its own `r` attribute. */
export function indexToColRef(index: number): string {
  let value = index + 1
  let out = ''
  while (value > 0) {
    const remainder = (value - 1) % 26
    out = String.fromCharCode(65 + remainder) + out
    value = Math.floor((value - 1) / 26)
  }
  return out
}

export function parseSharedStrings(xml: string): readonly string[] {
  const strings: string[] = []
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/gu
  let siMatch: RegExpExecArray | null
  while ((siMatch = siRe.exec(xml)) !== null) {
    const inner = siMatch[1]!
    const parts: string[] = []
    const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/gu
    let tMatch: RegExpExecArray | null
    while ((tMatch = tRe.exec(inner)) !== null) {
      parts.push(decodeXmlEntities(tMatch[1]!))
    }
    strings.push(parts.join(''))
  }
  return strings
}

export function resolveXlsxSheets(
  archive: Readonly<Record<string, Uint8Array>>,
): readonly { readonly name: string; readonly path: string }[] {
  const relsXml = archive['xl/_rels/workbook.xml.rels']
  const workbookXml = archive['xl/workbook.xml']
  if (workbookXml !== undefined && relsXml !== undefined) {
    const relTargets = new Map<string, string>()
    const relRe = /<Relationship\b[^>]*\bId="([^"]+)"[^>]*\bTarget="([^"]+)"[^>]*\/?>/gu
    const relReRev = /<Relationship\b[^>]*\bTarget="([^"]+)"[^>]*\bId="([^"]+)"[^>]*\/?>/gu
    const relText = strFromU8(relsXml)
    for (let m: RegExpExecArray | null; (m = relRe.exec(relText)) !== null;) {
      relTargets.set(m[1]!, m[2]!)
    }
    for (let m: RegExpExecArray | null; (m = relReRev.exec(relText)) !== null;) {
      relTargets.set(m[2]!, m[1]!)
    }
    const sheets: Array<{ name: string; path: string }> = []
    const wbText = strFromU8(workbookXml)
    const sheetRe = /<sheet\b([^>]+)\/?>/gu
    for (let m: RegExpExecArray | null; (m = sheetRe.exec(wbText)) !== null;) {
      const attrs = m[1]!
      const nameM = /\bname="([^"]+)"/u.exec(attrs)
      const rIdM = /\br:id="([^"]+)"/u.exec(attrs)
      if (nameM === null || rIdM === null) continue
      const target = relTargets.get(rIdM[1]!)
      if (target === undefined) continue
      const normalized = target.startsWith('/') ? target.slice(1) : (target.startsWith('xl/') ? target : `xl/${target}`)
      if (archive[normalized] !== undefined) {
        sheets.push({ name: decodeXmlEntities(nameM[1]!), path: normalized })
      }
    }
    if (sheets.length > 0) return sheets
  }
  return Object.keys(archive)
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/iu.test(k))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map((path, index) => ({ name: `Sheet${String(index + 1)}`, path }))
}

function numberAttr(attrs: string, name: string): number | null {
  const match = new RegExp(`\\b${name}="(\\d+)"`, 'u').exec(attrs)
  if (match === null) return null
  const value = Number.parseInt(match[1]!, 10)
  return Number.isSafeInteger(value) && value > 0 ? value : null
}

function textAttr(attrs: string, name: string): string | null {
  const match = new RegExp(`\\b${name}="([^"]*)"`, 'u').exec(attrs)
  return match === null ? null : match[1]!
}

function inlineString(body: string): string {
  const parts: string[] = []
  const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/gu
  for (let match: RegExpExecArray | null; (match = tRe.exec(body)) !== null;) {
    parts.push(decodeXmlEntities(match[1]!))
  }
  return parts.join('')
}

const IEEE_FLOAT_TAIL_RE = /^-?(?:0|[1-9]\d*)\.\d{10,}(?:e[+-]?\d+)?$/iu

/** Strip binary IEEE-754 representation tail noise from numeric OOXML `<v>` strings while
 *  preserving string cells, leading zeros, and genuine high-precision decimals. */
export function normalizeExcelFloatDisplay(raw: string): string {
  if (!IEEE_FLOAT_TAIL_RE.test(raw)) return raw
  const n = Number(raw)
  if (!Number.isFinite(n)) return raw
  const rounded = Number(n.toPrecision(12))
  if (!Number.isFinite(rounded)) return raw
  if (Math.abs(n - rounded) <= Number.EPSILON * Math.max(1, Math.abs(n)) * 16) {
    return String(rounded)
  }
  return raw
}

function cellValue(body: string, cellType: string | null, sharedStrings: readonly string[]): string {
  if (cellType === 'inlineStr') return inlineString(body).replace(/\r?\n/gu, ' ')
  const valueMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/u.exec(body)
  if (valueMatch === null) return ''
  const raw = decodeXmlEntities(valueMatch[1]!)
  if (cellType === 's') {
    const index = Number.parseInt(raw, 10)
    return Number.isInteger(index) && index >= 0 && index < sharedStrings.length ? (sharedStrings[index] ?? '') : ''
  }
  if (cellType === 'b') return raw === '1' ? 'TRUE' : raw === '0' ? 'FALSE' : raw
  const cleaned = raw.replace(/\r?\n/gu, ' ')
  if (cellType === 'str' || cellType === 'e') return cleaned
  return normalizeExcelFloatDisplay(cleaned)
}

function parseWorksheetCells(
  xml: string,
  sharedStrings: readonly string[],
  counter: { value: number },
): ReadonlyMap<string, XlsxCell> | null {
  const cells = new Map<string, XlsxCell>()
  const rowRe = /<row\b([^>]*)>([\s\S]*?)<\/row>/gu
  let rowFallback = 0
  for (let rm: RegExpExecArray | null; (rm = rowRe.exec(xml)) !== null;) {
    const rowNumber = numberAttr(rm[1]!, 'r') ?? rowFallback + 1
    rowFallback = rowNumber
    let columnFallback = 0
    const cellRe = /<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/gu
    for (let cm: RegExpExecArray | null; (cm = cellRe.exec(rm[2]!)) !== null;) {
      const attrs = cm[1]!
      const body = cm[2] ?? ''
      const ref = textAttr(attrs, 'r')
      const columnIndex = ref === null ? columnFallback : colRefToIndex(ref)
      if (columnIndex < 0) continue
      columnFallback = columnIndex + 1
      const cellRef = (ref === null ? `${indexToColRef(columnIndex)}${String(rowNumber)}` : ref).toUpperCase()
      const formulaMatch = /<f\b[^>]*>([\s\S]*?)<\/f>/u.exec(body)
      const formulaText = formulaMatch === null ? '' : decodeXmlEntities(formulaMatch[1]!).trim()
      const value = cellValue(body, textAttr(attrs, 't'), sharedStrings)
      if (value !== '' || formulaText !== '') {
        cells.set(cellRef, { value, formula: formulaText === '' ? null : formulaText })
        counter.value += 1
        if (counter.value > MAX_CELLS) return null
      }
    }
  }
  return cells
}

function isOleContainer(bytes: Buffer): boolean {
  if (bytes.length < OLE_SIGNATURE.length) return false
  return OLE_SIGNATURE.every((byte, index) => bytes[index] === byte)
}

export function readXlsxWorkbook(bytes: Buffer): XlsxRead {
  if (isOleContainer(bytes)) return { state: 'unsupported', code: 'xlsx-encrypted' }
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    return { state: 'unsupported', code: 'xlsx-not-ooxml' }
  }

  let oversized = false
  let totalBytes = 0
  let archive: Record<string, Uint8Array>
  try {
    archive = unzipSync(new Uint8Array(bytes), {
      filter: (file) => {
        if (!XLSX_ENTRY.test(file.name)) return false
        const size = typeof file.originalSize === 'number' ? file.originalSize : file.size
        if (!Number.isSafeInteger(size) || size < 0 || size > MAX_ENTRY_BYTES) {
          oversized = true
          return false
        }
        totalBytes += size
        if (totalBytes > MAX_TOTAL_BYTES) {
          oversized = true
          return false
        }
        return true
      },
    })
  } catch {
    return { state: 'unsupported', code: 'xlsx-unreadable' }
  }
  if (oversized) return { state: 'unsupported', code: 'xlsx-too-large' }

  const sheets = resolveXlsxSheets(archive)
  if (sheets.length === 0) return { state: 'unsupported', code: 'xlsx-no-sheets' }
  const sharedBytes = archive['xl/sharedStrings.xml']
  const sharedStrings = sharedBytes === undefined ? [] : parseSharedStrings(strFromU8(sharedBytes))
  const counter = { value: 0 }
  const read: XlsxSheet[] = []
  for (const sheet of sheets) {
    const entry = archive[sheet.path]
    if (entry === undefined) continue
    const cells = parseWorksheetCells(strFromU8(entry), sharedStrings, counter)
    if (cells === null) return { state: 'unsupported', code: 'xlsx-too-large' }
    read.push({ name: sheet.name, cells })
  }
  if (read.length === 0) return { state: 'unsupported', code: 'xlsx-no-sheets' }
  return { state: 'read', sheets: read, cellCount: counter.value }
}

export interface D97OfficeSheetMatrix {
  readonly name: string
  readonly rows: readonly (readonly string[])[]
  readonly rowCount: number
  readonly colCount: number
}

export type D97OfficeWorkbookParseResult =
  | { readonly state: 'read'; readonly sheets: readonly D97OfficeSheetMatrix[]; readonly cellCount: number }
  | { readonly state: 'unsupported'; readonly code: XlsxReadFailure }

const MAX_DISPLAY_ROWS = 2000
const MAX_DISPLAY_COLS = 256
const MAX_XLSX_FILE_BYTES = 32 * 1024 * 1024

function sheetCellsToMatrix(sheet: XlsxSheet): D97OfficeSheetMatrix {
  const byRow = new Map<number, Map<number, string>>()
  let maxRow = 0
  let maxCol = -1
  for (const [ref, cell] of sheet.cells.entries()) {
    const col = colRefToIndex(ref)
    const rowMatch = /(\d+)$/u.exec(ref)
    if (col < 0 || col >= MAX_DISPLAY_COLS || rowMatch === null) continue
    const row = Number.parseInt(rowMatch[1]!, 10)
    if (!Number.isSafeInteger(row) || row < 1 || row > MAX_DISPLAY_ROWS) continue
    let rowMap = byRow.get(row)
    if (rowMap === undefined) {
      rowMap = new Map<number, string>()
      byRow.set(row, rowMap)
    }
    rowMap.set(col, normalizeExcelFloatDisplay(cell.value))
    if (row > maxRow) maxRow = row
    if (col > maxCol) maxCol = col
  }
  if (maxRow === 0 || maxCol < 0) {
    return { name: sheet.name, rows: [], rowCount: 0, colCount: 0 }
  }
  const colCount = maxCol + 1
  const rows: string[][] = []
  for (let r = 1; r <= maxRow; r += 1) {
    const rowMap = byRow.get(r)
    rows.push(Array.from({ length: colCount }, (_, c) => rowMap?.get(c) ?? ''))
  }
  return { name: sheet.name, rows, rowCount: maxRow, colCount }
}

/** Parse all sheets of an OOXML `.xlsx` buffer in `xl/workbook.xml` order into 2D string matrices. */
export function parseXlsxWorkbookSheets(bytes: Uint8Array): D97OfficeWorkbookParseResult {
  const wb = readXlsxWorkbook(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength))
  if (wb.state !== 'read') return wb
  return {
    state: 'read',
    sheets: wb.sheets.map(sheetCellsToMatrix),
    cellCount: wb.cellCount,
  }
}

/** Safely read an `.xlsx` file (rejecting symlinks and oversized inputs) into multi-sheet matrices. */
export function readXlsxWorkbookSheetsFromFile(filePath: string): D97OfficeWorkbookParseResult {
  try {
    const st = lstatSync(filePath)
    if (st.isSymbolicLink() || !st.isFile() || st.size <= 0 || st.size > MAX_XLSX_FILE_BYTES) {
      return { state: 'unsupported', code: st.size > MAX_XLSX_FILE_BYTES ? 'xlsx-too-large' : 'xlsx-unreadable' }
    }
    const fd = openSync(filePath, constants.O_RDONLY | constants.O_NOFOLLOW)
    let buf: Buffer
    try {
      buf = readFileSync(fd)
    } finally {
      closeSync(fd)
    }
    return parseXlsxWorkbookSheets(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength))
  } catch {
    return { state: 'unsupported', code: 'xlsx-unreadable' }
  }
}
