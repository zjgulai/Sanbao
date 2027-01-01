/**
 * UI-T14 (T-W3-01): tolerant renderer-side parse of the tool-results projection.
 *
 * The main-process projection is already typed, but the renderer still treats every wire slot as
 * untrusted. A malformed table / key-values field must never blank the whole conversation: it
 * degrades to a `fallback` field whose collapsed diagnostic carries a static shape note — never
 * the raw payload, so no secret, token or machine path can cross this boundary twice.
 *
 * Extracted from `session.ts` when that file reached the 800-line budget.
 */
import { isRecord } from '../../../../base/record.js'
import { reference } from './session-parse.js'
import type { DesktopToolResult, DesktopToolResultField, DesktopToolResults } from './session.js'
import type { ToolResultBusinessCard } from '../../../../appservice/contracts.js'
import type { DeliverableViewNormalizedV1 } from '../../../../domain/deliverable-view-types.js'
import {
  parseCommerceDiagnosticsDTO,
  parseContentReviewReport,
  parseDeterministicCalculatorCard,
  parseKnowledgeCoverageSummary,
  parseMarketInsightItems,
  parseStoreSentimentSessionCard,
} from '../../../../domain/evo-contracts.js'

const MAX_TABLE_COLUMNS = 12
const MAX_TABLE_ROWS = 100
const MAX_FIELD_NAME = 200
const FALLBACK_CODE = 'tool-result-shape-fallback'

function scalarText(value: unknown): string | null {
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'boolean') return value ? '是' : '否'
  if (value === null || value === undefined) return '（无值）'
  return null
}

function describeShape(input: unknown): string {
  if (!isRecord(input)) return `type=${Array.isArray(input) ? 'array' : typeof input}`
  const kind = typeof input.kind === 'string' ? input.kind.slice(0, 40) : 'missing'
  return `kind=${kind}`
}

function fallbackOf(input: unknown, reason: string): DesktopToolResultField {
  return { kind: 'fallback', code: FALLBACK_CODE, techDetail: `${reason} · ${describeShape(input)}` }
}

function parseField(input: unknown): DesktopToolResultField {
  if (!isRecord(input) || typeof input.kind !== 'string') return fallbackOf(input, '字段结构无法识别')
  if (input.kind === 'text') return typeof input.text === 'string' ? { kind: 'text', text: input.text } : fallbackOf(input, '文本字段缺少正文')
  if (input.kind === 'key-values') {
    if (!Array.isArray(input.entries)) return fallbackOf(input, '键值字段缺少条目')
    const entries: { name: string, value: string }[] = []
    for (const entry of input.entries) {
      if (!isRecord(entry)) return fallbackOf(input, '键值条目不是对象')
      const name = typeof entry.name === 'string' ? entry.name : ''
      const value = scalarText(entry.value)
      if (value === null) return fallbackOf(input, '键值条目含无法展示的值')
      entries.push({ name: name === '' ? '（未命名）' : name.slice(0, MAX_FIELD_NAME), value })
    }
    return { kind: 'key-values', entries }
  }
  if (input.kind === 'table') {
    if (!Array.isArray(input.columns) || input.columns.length === 0
      || input.columns.length > MAX_TABLE_COLUMNS || !Array.isArray(input.rows)
      || input.rows.length > MAX_TABLE_ROWS) return fallbackOf(input, '表格字段缺少可读行列')
    const columns: string[] = []
    for (const column of input.columns) {
      if (typeof column !== 'string') return fallbackOf(input, '表头含无法展示的值')
      columns.push(column.slice(0, MAX_FIELD_NAME))
    }
    const rows: string[][] = []
    for (const row of input.rows) {
      if (!Array.isArray(row) || row.length > columns.length) return fallbackOf(input, '表格行结构与表头不一致')
      const cells: string[] = []
      for (const cell of row) {
        const text = typeof cell === 'string' ? cell : (typeof cell === 'number' && Number.isFinite(cell) ? String(cell) : null)
        if (text === null) return fallbackOf(input, '单元格含无法展示的值')
        cells.push(text)
      }
      while (cells.length < columns.length) cells.push('')
      rows.push(cells)
    }
    return { kind: 'table', columns, rows }
  }
  if (input.kind === 'link') {
    return typeof input.label === 'string' && typeof input.host === 'string' && typeof input.url === 'string'
      ? { kind: 'link', label: input.label, host: input.host, url: input.url } : fallbackOf(input, '链接字段缺少目标')
  }
  if (input.kind === 'image') {
    return reference(input.name) && reference(input.artifactId) && typeof input.version === 'string'
      ? { kind: 'image', name: input.name, artifactId: input.artifactId, version: input.version } : fallbackOf(input, '图片字段缺少产物引用')
  }
  if (input.kind === 'refused') return typeof input.code === 'string' ? { kind: 'refused', code: input.code } : fallbackOf(input, '拒绝说明缺少原因')
  if (input.kind === 'fallback') {
    return typeof input.code === 'string' && typeof input.techDetail === 'string'
      ? { kind: 'fallback', code: input.code, techDetail: input.techDetail } : fallbackOf(input, '降级说明缺少内容')
  }
  return fallbackOf(input, '字段类型不在可展示范围内')
}

function parseBusinessCard(input: unknown): ToolResultBusinessCard | null {
  if (!isRecord(input)) return null
  if (input.kind === 'commerce-diagnostics') {
    const diagnostics = parseCommerceDiagnosticsDTO(input.diagnostics)
    return diagnostics === null ? null : { kind: 'commerce-diagnostics', diagnostics }
  }
  if (input.kind === 'market-insights') {
    const items = parseMarketInsightItems(input.items)
    return items === null ? null : { kind: 'market-insights', items }
  }
  if (input.kind === 'content-review') {
    const report = parseContentReviewReport(input.report)
    return report === null ? null : { kind: 'content-review', report }
  }
  if (input.kind === 'knowledge-coverage') {
    const coverage = parseKnowledgeCoverageSummary(input.coverage)
    return coverage === null ? null : { kind: 'knowledge-coverage', coverage }
  }
  if (input.kind === 'deterministic-calculator') {
    const card = parseDeterministicCalculatorCard(input.card)
    return card === null ? null : { kind: 'deterministic-calculator', card }
  }
  if (input.kind === 'store-sentiment') {
    const card = parseStoreSentimentSessionCard(input.card)
    return card === null ? null : { kind: 'store-sentiment', card }
  }
  if (input.kind === 'deliverable-view') {
    const v = input.view
    if (!isRecord(v) || v.schema !== 'sage.deliverable_view.v1' || typeof v.title !== 'string'
      || !Array.isArray(v.blocks) || v.blocks.length === 0 || v.blocks.length > 25
      || v.externalWriteAuthorized !== false) return null
    return { kind: 'deliverable-view', view: v as unknown as DeliverableViewNormalizedV1 }
  }
  return null
}

function parseResult(row: unknown, index: number): DesktopToolResult {
  const record = isRecord(row) ? row : {}
  const resultId = typeof record.resultId === 'string' && record.resultId !== '' ? record.resultId : `fallback:${String(index)}`
  const tool = typeof record.tool === 'string' ? record.tool : ''
  const title = typeof record.title === 'string' && record.title !== '' ? record.title : '工具结果结构异常'
  const at = typeof record.at === 'string' ? record.at : ''
  const turn = typeof record.turn === 'number' && Number.isSafeInteger(record.turn) ? record.turn : null
  if (record.state === 'unsupported' && typeof record.declaredType === 'string') {
    return { resultId, tool, title, at, turn, state: 'unsupported', declaredType: record.declaredType }
  }
  if (!Array.isArray(record.fields)) {
    return {
      resultId, tool, title, at, turn, state: 'read',
      fields: [fallbackOf(record, '结果缺少字段列表')],
    }
  }
  const fields = record.fields.map((field) => parseField(field))
  const businessCard = parseBusinessCard(record.businessCard)
  if (businessCard !== null) {
    // The structured card is the whole projection; its raw field list was a transport detail.
    return { resultId, tool, title, at, turn, state: 'read', fields: [], businessCard }
  }
  if (record.businessCard !== undefined) fields.unshift(fallbackOf(record.businessCard, '结构化业务卡片缺少可核验字段'))
  return {
    resultId, tool, title, at, turn, state: 'read',
    fields,
  }
}

/**
 * `null` only for an absent slot (no tool results were ever reported). A present-but-malformed
 * envelope becomes `unavailable` with its own reason — an unreadable projection is never
 * rendered as "no results".
 */
/** T-W6-01: the knowledge-query coverage summary rides the same tool-results slot but renders
 *  as the flat process section, not as a conversation card. First valid summary wins; absent
 *  means no section (never a fabricated empty coverage). */
export function firstKnowledgeCoverage(
  toolResults: DesktopToolResults | null,
): Extract<ToolResultBusinessCard, { kind: 'knowledge-coverage' }>['coverage'] | undefined {
  if (toolResults === null || toolResults.state !== 'read') return undefined
  for (const result of toolResults.results) {
    if (result.state !== 'read' || result.businessCard === undefined) continue
    if (result.businessCard.kind === 'knowledge-coverage') return result.businessCard.coverage
  }
  return undefined
}

export function parseToolResults(input: unknown): DesktopToolResults | null {
  if (input === undefined || input === null) return null
  if (!isRecord(input)) return { state: 'unavailable', reason: 'tool-results-shape-unreadable' }
  if (input.state === 'unavailable') {
    return typeof input.reason === 'string' ? { state: 'unavailable', reason: input.reason } : { state: 'unavailable', reason: 'tool-results-shape-unreadable' }
  }
  if (input.state !== 'read' || !Array.isArray(input.results)) {
    return { state: 'unavailable', reason: 'tool-results-shape-unreadable' }
  }
  return { state: 'read', results: input.results.map((row, index) => parseResult(row, index)) }
}
