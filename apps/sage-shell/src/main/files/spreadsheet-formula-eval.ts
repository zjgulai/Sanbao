/**
 * Pure deterministic spreadsheet formula evaluator & financial KPI delta calculator (`SAGE-W3-01`, `ADR-0668`).
 *
 * Evaluates Excel arithmetic & common financial functions (`ROUND`, `SUM`, `MAX`, `MIN`, `AVERAGE`,
 * `ABS`, `IF`, `IFERROR`, cell refs, ranges, `%`, comparisons) via recursive descent without `eval`.
 */
import { colRefToIndex, indexToColRef, type XlsxSheet } from './ooxml.js'

export interface SpreadsheetFinancialKpiDelta {
  readonly grossMarginBefore: number | null
  readonly grossMarginAfter: number | null
  readonly grossMarginDelta: number | null
  readonly breakEvenRoasBefore: number | null
  readonly breakEvenRoasAfter: number | null
  readonly breakEvenRoasDelta: number | null
  readonly summaryZh: string
}

export interface SpreadsheetRecalculatedCell {
  readonly sheet: string
  readonly cellRef: string
  readonly formula: string
  readonly previousValue: string
  readonly nextValue: string
}

export const SPREADSHEET_CELL_REF_RE = /^([A-Z]+)(\d+)$/u
const MARGIN_LABEL_RE = /毛利|净利率|gross\s*margin|net\s*margin/iu
const ROAS_LABEL_RE = /保本\s*roas|盈亏平衡\s*roas|break[- ]?even\s*roas/iu

export function parseSpreadsheetNum(raw: string | number | boolean | undefined): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null
  if (typeof raw === 'boolean') return raw ? 1 : 0
  if (typeof raw !== 'string') return null
  const clean = raw.replaceAll(',', '').replace(/[¥$€£%\s]/gu, '')
  if (clean === '' || !/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/u.test(clean)) return null
  const n = Number(clean)
  return Number.isFinite(n) ? n : null
}

type Tok =
  | { readonly k: 'num'; readonly v: number }
  | { readonly k: 'id'; readonly v: string }
  | { readonly k: 'op'; readonly v: string }

function tokenizeFormula(expr: string): readonly Tok[] {
  const src = expr.startsWith('=') ? expr.slice(1) : expr
  const out: Tok[] = []
  let i = 0
  while (i < src.length) {
    const ch = src[i]!
    if (/\s/u.test(ch)) { i += 1; continue }
    const numM = /^(?:\d+(?:\.\d*)?|\.\d+)/u.exec(src.slice(i))
    if (numM !== null) { out.push({ k: 'num', v: Number(numM[0]) }); i += numM[0].length; continue }
    const two = src.slice(i, i + 2)
    if (two === '<=' || two === '>=' || two === '<>') { out.push({ k: 'op', v: two }); i += 2; continue }
    if ('+-*/=<>(),:%'.includes(ch)) { out.push({ k: 'op', v: ch }); i += 1; continue }
    const idM = /^(?:'[^']+'!|[A-Za-z0-9_]+!)?\$?[A-Za-z_][A-Za-z0-9_.]*\$?\d*/u.exec(src.slice(i))
    if (idM !== null && idM[0] !== '') { out.push({ k: 'id', v: idM[0] }); i += idM[0].length; continue }
    return []
  }
  return out
}

export function evaluateSpreadsheetFormula(
  formula: string,
  currentSheet: string,
  values: ReadonlyMap<string, ReadonlyMap<string, number | string | boolean>>,
): number | null {
  const toks = tokenizeFormula(formula)
  if (toks.length === 0) return null
  let pos = 0
  const peek = (): Tok | undefined => toks[pos]
  const resolveRef = (raw: string): { readonly sheet: string; readonly ref: string } | null => {
    const bang = raw.indexOf('!')
    const sheet = bang === -1 ? currentSheet : raw.slice(0, bang).replace(/^'|'$/gu, '')
    const ref = (bang === -1 ? raw : raw.slice(bang + 1)).replaceAll('$', '').toUpperCase()
    return SPREADSHEET_CELL_REF_RE.test(ref) ? { sheet, ref } : null
  }
  const readCellNum = (raw: string): number => {
    const target = resolveRef(raw)
    if (target === null) return Number.NaN
    const v = values.get(target.sheet)?.get(target.ref)
    return v === undefined || v === '' ? 0 : (parseSpreadsheetNum(v) ?? 0)
  }
  const expandRange = (aRaw: string, bRaw: string): number[] => {
    const a = resolveRef(aRaw)
    const b = resolveRef(bRaw)
    if (a === null || b === null) return []
    const am = SPREADSHEET_CELL_REF_RE.exec(a.ref)!
    const bm = SPREADSHEET_CELL_REF_RE.exec(b.ref)!
    const [c1, c2] = [colRefToIndex(am[1]!), colRefToIndex(bm[1]!)].sort((x, y) => x - y) as [number, number]
    const [r1, r2] = [Number(am[2]!), Number(bm[2]!)].sort((x, y) => x - y) as [number, number]
    const nums: number[] = []
    for (let r = r1; r <= r2; r += 1) {
      for (let c = c1; c <= c2; c += 1) {
        const n = parseSpreadsheetNum(values.get(a.sheet)?.get(`${indexToColRef(c)}${String(r)}`))
        if (n !== null) nums.push(n)
      }
    }
    return nums
  }
  const parseCmp = (): number => {
    let left = parseAdd()
    const t = peek()
    if (t?.k === 'op' && ['=', '<>', '<=', '>=', '<', '>'].includes(t.v)) {
      pos += 1
      const right = parseAdd()
      const hit = t.v === '=' ? left === right : t.v === '<>' ? left !== right
        : t.v === '<=' ? left <= right : t.v === '>=' ? left >= right : t.v === '<' ? left < right : left > right
      left = hit ? 1 : 0
    }
    return left
  }
  const parseAdd = (): number => {
    let v = parseMul()
    while (peek()?.k === 'op' && (peek()!.v === '+' || peek()!.v === '-')) {
      const op = toks[pos++]!.v
      v = op === '+' ? v + parseMul() : v - parseMul()
    }
    return v
  }
  const parseMul = (): number => {
    let v = parseUnary()
    while (peek()?.k === 'op' && (peek()!.v === '*' || peek()!.v === '/')) {
      const op = toks[pos++]!.v
      const r = parseUnary()
      v = op === '*' ? v * r : (r === 0 ? Number.NaN : v / r)
    }
    return v
  }
  const parseUnary = (): number => {
    if (peek()?.k === 'op' && (peek()!.v === '+' || peek()!.v === '-')) {
      return toks[pos++]!.v === '-' ? -parseUnary() : parseUnary()
    }
    let v = parsePrimary()
    while (peek()?.k === 'op' && peek()!.v === '%') { pos += 1; v /= 100 }
    return v
  }
  const parsePrimary = (): number => {
    const t = peek()
    if (t === undefined) return Number.NaN
    if (t.k === 'num') { pos += 1; return t.v }
    if (t.k === 'op' && t.v === '(') {
      pos += 1
      const inner = parseCmp()
      if (peek()?.k === 'op' && peek()!.v === ')') pos += 1
      return inner
    }
    if (t.k !== 'id') return Number.NaN
    pos += 1
    const fn = t.v.toUpperCase()
    if (fn === 'TRUE') return 1
    if (fn === 'FALSE') return 0
    if (peek()?.k !== 'op' || peek()!.v !== '(') return readCellNum(t.v)
    pos += 1
    const args: number[] = []
    while (peek() !== undefined && !(peek()!.k === 'op' && peek()!.v === ')')) {
      if (peek()!.k === 'id' && toks[pos + 1]?.k === 'op' && toks[pos + 1]!.v === ':' && toks[pos + 2]?.k === 'id') {
        args.push(...expandRange(toks[pos]!.v as string, toks[pos + 2]!.v as string))
        pos += 3
      } else {
        args.push(parseCmp())
      }
      if (peek()?.k === 'op' && peek()!.v === ',') pos += 1
    }
    if (peek()?.k === 'op' && peek()!.v === ')') pos += 1
    if (fn === 'ROUND') {
      const x = args[0] ?? Number.NaN
      const f = 10 ** Math.trunc(args[1] ?? 0)
      return Math.round((x + Math.sign(x || 1) * Number.EPSILON) * f) / f
    }
    if (fn === 'SUM') return args.reduce((a, b) => a + b, 0)
    if (fn === 'MAX') return args.length === 0 ? 0 : Math.max(...args)
    if (fn === 'MIN') return args.length === 0 ? 0 : Math.min(...args)
    if (fn === 'AVERAGE') return args.length === 0 ? 0 : args.reduce((a, b) => a + b, 0) / args.length
    if (fn === 'ABS') return Math.abs(args[0] ?? Number.NaN)
    if (fn === 'IF') return (args[0] ?? 0) !== 0 ? (args[1] ?? 0) : (args[2] ?? 0)
    if (fn === 'IFERROR') return Number.isFinite(args[0] ?? Number.NaN) ? args[0]! : (args[1] ?? 0)
    return Number.NaN
  }
  const result = parseCmp()
  return pos === toks.length && Number.isFinite(result) ? result : null
}

function findMetricPair(
  oldSheets: readonly XlsxSheet[],
  newSheets: readonly XlsxSheet[],
  labelRe: RegExp,
  asRatio: boolean,
): { readonly before: number; readonly after: number } | null {
  for (const sheet of newSheets) {
    for (const [ref, cell] of sheet.cells) {
      if (!labelRe.test(cell.value.trim())) continue
      const m = SPREADSHEET_CELL_REF_RE.exec(ref)!
      const col = colRefToIndex(m[1]!)
      const row = Number.parseInt(m[2]!, 10)
      const candidates = [1, 2, 3].flatMap((d) => [
        `${indexToColRef(col + d)}${String(row)}`,
        `${indexToColRef(col)}${String(row + d)}`,
      ])
      for (const targetRef of candidates) {
        const afterRaw = sheet.cells.get(targetRef)?.value
        const afterNum = parseSpreadsheetNum(afterRaw)
        if (afterNum === null) continue
        const oldRaw = oldSheets.find((s) => s.name === sheet.name)?.cells.get(targetRef)?.value
        const beforeNum = parseSpreadsheetNum(oldRaw) ?? afterNum
        const norm = (n: number, raw: string | undefined): number =>
          asRatio && ((raw?.includes('%') ?? false) || Math.abs(n) > 1.5) ? n / 100 : n
        return { before: norm(beforeNum, oldRaw), after: norm(afterNum, afterRaw) }
      }
    }
  }
  return null
}

export function buildSpreadsheetKpiDelta(
  oldSheets: readonly XlsxSheet[],
  newSheets: readonly XlsxSheet[],
  recalc: readonly SpreadsheetRecalculatedCell[],
  updatedCount: number,
): SpreadsheetFinancialKpiDelta {
  let margin = findMetricPair(oldSheets, newSheets, MARGIN_LABEL_RE, true)
  if (margin === null) {
    const ratioCell = recalc.find((r) => /\//u.test(r.formula))
    if (ratioCell !== undefined) {
      const b = parseSpreadsheetNum(ratioCell.previousValue)
      const a = parseSpreadsheetNum(ratioCell.nextValue)
      if (b !== null && a !== null && Math.abs(a) <= 1.5) margin = { before: b, after: a }
    }
  }
  const roas = findMetricPair(oldSheets, newSheets, ROAS_LABEL_RE, false)
  const gmDelta = margin === null ? null : Math.round((margin.after - margin.before) * 10000) / 10000
  const roasDelta = roas === null ? null : Math.round((roas.after - roas.before) * 100) / 100
  const parts: string[] = []
  if (margin !== null && gmDelta !== null) {
    const pp = gmDelta * 100
    parts.push(`预估净毛利率 ${(margin.before * 100).toFixed(1)}% → ${(margin.after * 100).toFixed(1)}% (${pp >= 0 ? '+' : ''}${pp.toFixed(1)}pp)`)
  }
  if (roas !== null && roasDelta !== null) {
    parts.push(`保本 ROAS ${roas.before.toFixed(2)} → ${roas.after.toFixed(2)} (${roasDelta >= 0 ? '+' : ''}${roasDelta.toFixed(2)})`)
  }
  return {
    grossMarginBefore: margin?.before ?? null,
    grossMarginAfter: margin?.after ?? null,
    grossMarginDelta: gmDelta,
    breakEvenRoasBefore: roas?.before ?? null,
    breakEvenRoasAfter: roas?.after ?? null,
    breakEvenRoasDelta: roasDelta,
    summaryZh: parts.length > 0 ? parts.join(' · ') : `已更新 ${String(updatedCount)} 项输入参数，重算 ${String(recalc.length)} 项派生公式`,
  }
}
