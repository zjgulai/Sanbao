/** Ticket 033 (US-175/176, D-048): typed tool results rendered by Sage-owned components.
 *
 * The declaration is plugin-side data, so it is treated as untrusted input: a strict parser admits
 * exactly the supported types with bounded sizes, and everything else is refused **by name**
 * (`tool-result-type-unsupported`) — never approximated by substitute rendering. Sensitive fields
 * arrive masked; the raw payload never crosses this projection. Images are admitted only when the
 * reference resolves to a READY image artifact of this run (the same permission home the 015
 * preview reads under) — an unresolvable or non-image reference is a refused entry, not a guess.
 * This module renders values; it executes nothing: no scripts, no interpolated markup, and no
 * authoritative action input — the only interactive entries are the caller's explicit open
 * actions (external link / artifact preview) built by the renderer.
 */
import type {
  ToolResultBusinessCard,
  ToolResultFallbackField,
  ToolResultField,
  ToolResultUnsupportedView,
  ToolResultView,
  ToolResultsStatus,
} from '../../appservice/contracts.js'
import { readExternalUrl } from '../shell/external-links.js'
import type { ArtifactRecord } from '../matter/artifacts.js'
import { isRecord } from '../../base/record.js'
import { scrubSensitiveText } from './approval-summary.js'
import { sanitizeSellerOutputText } from '../domain/seller-output-guard.js'
import { isDeterministicCalculatorToolName } from '../commerce/deterministic-calculator-service.js'
import { MAX_DELIVERABLE_VIEW_TEXT, normalizeDeliverableView } from './deliverable-view-normalizer.js'
import {
  parseCommerceDiagnosticsDTO,
  parseContentReviewReport,
  parseDeterministicCalculatorCard,
  parseKnowledgeCoverageSummary,
  parseMarketInsightItems,
  parseStoreSentimentSessionCard,
} from '../../domain/evo-contracts.js'

const MAX_RESULTS = 32
const MAX_TITLE = 200
const MAX_TOOL = 80
const MAX_TEXT = 8192
const MAX_FIELDS = 32
const MAX_NAME = 80
const MAX_VALUE = 2000
const MAX_COLUMNS = 12
const MAX_ROWS = 100
const MAX_CELL = 400
const MASK = '（已脱敏）'
const FALLBACK_CODE = 'tool-result-shape-fallback'
const MAX_TECH_DETAIL = 600
const SENSITIVE_KEY = /(?:authorization|token|secret|password|passwd|api[_-]?key|access[_-]?key|cookie|credential)/iu

export interface ToolResultsDeps {
  /** The declarations currently on offer (unwired in production ⇒ no source, honest unavailable). */
  readonly declarations?: () => readonly unknown[]
  /** The 015 artifact home: image refs are admitted only as READY images of this run. */
  readonly artifactRecord: (artifactId: string) => ArtifactRecord | undefined
}

export interface ToolResultsStore {
  readonly list: () => ToolResultsStatus
}

function displayText(text: string, max: number): string {
  return sanitizeSellerOutputText(text).slice(0, max)
}

function boundedString(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.length <= max ? value : null
}

/** UI-T14: scalar coercion for a tolerant table / key-values projection. `null` means the value
 *  cannot be shown as text at all; the caller then degrades the whole field to `fallback` rather
 *  than dropping it or inventing a substitute. */
function tolerantText(value: unknown, max: number): string | null {
  if (typeof value === 'string') return value.length <= max ? displayText(value, max) : null
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'boolean') return value ? '是' : '否'
  return null
}

/** A sanitized structural snapshot for the collapsed diagnostic area. Values of sensitive-named
 *  keys never enter it; strings, paths, tokens and shell fragments are scrubbed by the shared
 *  main-process scrubber; the result is bounded. */
function sanitizedSnapshot(raw: unknown): string {
  const seen = new WeakSet<object>()
  let json: string
  try {
    json = JSON.stringify(raw, (key, value: unknown) => {
      if (SENSITIVE_KEY.test(key)) return MASK
      if (typeof value === 'string') {
        const sanitized = sanitizeSellerOutputText(value)
        return sanitized.length <= 160 ? sanitized : `${sanitized.slice(0, 160)}…`
      }
      if (typeof value === 'object' && value !== null) {
        if (seen.has(value as object)) return '（循环引用）'
        seen.add(value as object)
      }
      return value
    }, 2) ?? ''
  } catch {
    json = `shape=${Array.isArray(raw) ? 'array' : typeof raw}`
  }
  return displayText(scrubSensitiveText(json), MAX_TECH_DETAIL)
}

function fallbackOf(raw: Record<string, unknown>, reason: string): ToolResultFallbackField {
  const detail = scrubSensitiveText(`${reason} · ${sanitizedSnapshot(raw)}`)
  return { kind: 'fallback', code: FALLBACK_CODE, techDetail: displayText(detail, MAX_TECH_DETAIL) }
}

/** T-W6-01: the four structured business types are projected only after their own domain guard
 *  admits every field. A malformed payload never yields a partial card: it degrades to the same
 *  sanitized `fallback` field the tolerant table path uses. */
type StructuredBusiness = { readonly card: ToolResultBusinessCard } | { readonly reason: string }

function structuredBusinessOf(raw: Record<string, unknown>): StructuredBusiness | null {
  if (raw.type === 'commerce-diagnostics') {
    const diagnostics = parseCommerceDiagnosticsDTO(raw.diagnostics)
    return diagnostics === null
      ? { reason: '经营诊断卡片缺少可核验字段' }
      : { card: { kind: 'commerce-diagnostics', diagnostics } }
  }
  if (raw.type === 'market-insights') {
    const items = parseMarketInsightItems(raw.items)
    return items === null
      ? { reason: '市场洞察卡片缺少可核验字段' }
      : { card: { kind: 'market-insights', items } }
  }
  if (raw.type === 'content-review') {
    const report = parseContentReviewReport(raw.report)
    return report === null
      ? { reason: '内容审核卡片缺少可核验字段' }
      : { card: { kind: 'content-review', report } }
  }
  if (raw.type === 'knowledge-coverage') {
    const coverage = parseKnowledgeCoverageSummary(raw.coverage)
    return coverage === null
      ? { reason: '知识覆盖摘要缺少可核验字段' }
      : { card: { kind: 'knowledge-coverage', coverage } }
  }
  if (raw.type === 'deterministic-calculator') {
    const card = parseDeterministicCalculatorCard(raw.card ?? raw)
    return card === null
      ? { reason: '确定性核算卡片缺少可核验字段' }
      : { card: { kind: 'deterministic-calculator', card } }
  }
  if (raw.type === 'store-sentiment') {
    const card = parseStoreSentimentSessionCard(raw.card ?? raw)
    return card === null
      ? { reason: '情绪分析卡片缺少可核验字段' }
      : { card: { kind: 'store-sentiment', card } }
  }
  if (raw.type === 'deliverable-view') {
    let payload: unknown = raw.view ?? raw.deliverableView ?? raw
    if (typeof raw.text === 'string') {
      if (raw.text.length > MAX_DELIVERABLE_VIEW_TEXT) return { reason: '交付视图结构未通过契约校验' }
      try {
        payload = JSON.parse(raw.text)
      } catch {
        return { reason: '交付视图结构未通过契约校验' }
      }
    }
    const view = normalizeDeliverableView(payload)
    return view === null
      ? { reason: '交付视图结构未通过契约校验' }
      : { card: { kind: 'deliverable-view', view } }
  }
  if (raw.type === 'text' && typeof raw.text === 'string' && raw.text.trimStart().startsWith('{')) {
    const normalizedTool = typeof raw.tool === 'string'
      ? raw.tool.replace(/^mcp__sage(?:_commerce_operators|-commerce-operators)__/u, '')
      : ''
    if (normalizedTool !== '' && isDeterministicCalculatorToolName(normalizedTool)) {
      try {
        const parsed: unknown = JSON.parse(raw.text)
        if (isRecord(parsed) && parsed.ok === false) {
          return { reason: typeof parsed.message === 'string' && parsed.message !== '' ? parsed.message : '确定性核算入参校验未通过' }
        }
        const card = parseDeterministicCalculatorCard(parsed)
        return card === null || card.invocations.some(invocation => invocation.calculator_kind !== normalizedTool)
          ? { reason: '确定性核算结果未通过真值校验' }
          : { card: { kind: 'deterministic-calculator', card } }
      } catch {
        return { reason: '确定性核算返回结构无法解析' }
      }
    }
    try {
      const parsed: unknown = JSON.parse(raw.text)
      if (isRecord(parsed)) {
        if (parsed.schema === 'sage.deliverable_view.v1' || parsed.schema_version === 'sage.deliverable_view.v1' || isRecord(parsed.view_template)) {
          if (raw.text.length > MAX_DELIVERABLE_VIEW_TEXT) return { reason: '交付视图结构未通过契约校验' }
          const view = normalizeDeliverableView(parsed)
          if (view !== null) return { card: { kind: 'deliverable-view', view } }
        }
        if (parsed.type === 'store-sentiment' || parsed.kind === 'store-sentiment') {
          const card = parseStoreSentimentSessionCard(parsed.card ?? parsed)
          if (card !== null) return { card: { kind: 'store-sentiment', card } }
        }
        if (parsed.type === 'content-review' || parsed.kind === 'content-review') {
          const report = parseContentReviewReport(parsed.report ?? parsed)
          if (report !== null) return { card: { kind: 'content-review', report } }
        }
        if (parsed.type === 'commerce-diagnostics' || parsed.kind === 'commerce-diagnostics') {
          const diagnostics = parseCommerceDiagnosticsDTO(parsed.diagnostics ?? parsed)
          if (diagnostics !== null) return { card: { kind: 'commerce-diagnostics', diagnostics } }
        }
        if (parsed.type === 'market-insights' || parsed.kind === 'market-insights') {
          const items = parseMarketInsightItems(parsed.items ?? parsed)
          if (items !== null) return { card: { kind: 'market-insights', items } }
        }
      }
    } catch {
      // Plain text starting with `{` is not an error; fall through to normal text rendering.
    }
  }
  return null
}

/** Only display fields are copied. Identifiers, action payloads and precise review inputs stay intact. */
function sellerBusinessCard(card: ToolResultBusinessCard): ToolResultBusinessCard {
  switch (card.kind) {
    case 'commerce-diagnostics': {
      const diagnostics = card.diagnostics
      const metric = <T extends { readonly periodLabel: string }>(cell: T): T => ({
        ...cell, periodLabel: displayText(cell.periodLabel, 40),
      })
      return { ...card, diagnostics: {
        ...diagnostics,
        coreMetrics: {
          sessions: metric(diagnostics.coreMetrics.sessions),
          conversionRatePct: metric(diagnostics.coreMetrics.conversionRatePct),
          adSpend: metric(diagnostics.coreMetrics.adSpend),
          roas: metric(diagnostics.coreMetrics.roas),
        },
        derivedInsights: diagnostics.derivedInsights.map((insight) => ({ ...insight, statement: displayText(insight.statement, 1200) })),
        actions: diagnostics.actions.map((action) => ({
          ...action, label: displayText(action.label, 120),
          ...(action.unavailableHint === undefined ? {} : { unavailableHint: displayText(action.unavailableHint, 200) }),
        })),
      } }
    }
    case 'market-insights':
      return { ...card, items: card.items.map((item) => ({
        ...item,
        claimText: displayText(item.claimText, 1200),
        ...(item.conflictingClaims === undefined ? {} : { conflictingClaims: [
          displayText(item.conflictingClaims[0], 1200), displayText(item.conflictingClaims[1], 1200),
        ] as const }),
        occurrenceRefs: item.occurrenceRefs.map((ref) => ({
          ...ref, docTitle: displayText(ref.docTitle, 200), excerpt: displayText(ref.excerpt, 1200),
        })),
      })) }
    case 'knowledge-coverage':
      return { ...card, coverage: {
        ...card.coverage,
        queries: card.coverage.queries.map((query) => ({
          ...query, libraryLabel: displayText(query.libraryLabel, 200),
          ...(query.detail === undefined ? {} : { detail: displayText(query.detail, 400) }),
        })),
        sources: card.coverage.sources.map((source) => ({ ...source, label: displayText(source.label, 200) })),
        skills: card.coverage.skills.map((skill) => ({ ...skill, label: displayText(skill.label, 200) })),
      } }
    case 'deterministic-calculator':
      return { ...card, card: {
        ...card.card,
        ...(card.card.title === undefined ? {} : { title: displayText(card.card.title, 160) }),
      } }
    case 'content-review':
    case 'store-sentiment':
    case 'deliverable-view':
      return card
  }
}

/** Tolerant key-values: scalar values are shown, a missing name becomes an explicit placeholder,
 *  a non-scalar entry degrades the whole field. Sensitive entries keep the mask. */
function keyValuesField(raw: Record<string, unknown>): ToolResultField {
  if (!Array.isArray(raw.fields) || raw.fields.length === 0 || raw.fields.length > MAX_FIELDS) {
    return fallbackOf(raw, '键值字段无法按当前结构读取')
  }
  const entries: { name: string, value: string }[] = []
  for (const entry of raw.fields) {
    if (!isRecord(entry)) return fallbackOf(raw, '键值条目不是对象')
    const name = entry.name === null || entry.name === undefined ? '' : tolerantText(entry.name, MAX_NAME)
    // An absent value is named explicitly; it is never rendered as if it were an empty fact.
    const valueText = entry.value === null || entry.value === undefined ? '' : tolerantText(entry.value, MAX_VALUE)
    if (name === null || valueText === null) return fallbackOf(raw, '键值条目含无法展示的值')
    if (entry.sensitive === true) {
      entries.push({ name: name === '' ? '（未命名）' : name, value: MASK })
      continue
    }
    entries.push({ name: name === '' ? '（未命名）' : name, value: valueText === '' ? '（无值）' : valueText })
  }
  return { kind: 'key-values', entries }
}

/** Tolerant table: scalar cells and short rows are normalized; a longer row or a non-scalar cell
 *  would lose data, so that field degrades instead. */
function tableField(raw: Record<string, unknown>): ToolResultField {
  const columns = Array.isArray(raw.columns) ? raw.columns : null
  const rows = Array.isArray(raw.rows) ? raw.rows : null
  if (columns === null || rows === null || columns.length === 0 || columns.length > MAX_COLUMNS || rows.length > MAX_ROWS) {
    return fallbackOf(raw, '表格字段无法按当前结构读取')
  }
  const header: string[] = []
  for (const column of columns) {
    const text = tolerantText(column, MAX_NAME)
    if (text === null) return fallbackOf(raw, '表头含无法展示的值')
    header.push(text === '' ? '（未命名列）' : text)
  }
  const body: string[][] = []
  for (const row of rows) {
    if (!Array.isArray(row) || row.length > columns.length) return fallbackOf(raw, '表格行含多余单元格')
    const cells: string[] = []
    for (const cell of row) {
      // A null / absent cell is visibly blank, never dropped and never zero-filled.
      const text = cell === null || cell === undefined ? '' : tolerantText(cell, MAX_CELL)
      if (text === null) return fallbackOf(raw, '单元格含无法展示的值')
      cells.push(text)
    }
    while (cells.length < columns.length) cells.push('')
    body.push(cells)
  }
  return { kind: 'table', columns: header, rows: body }
}

/** One field of a supported declaration → its view, or a refused entry with its own code. */
function fieldOf(raw: Record<string, unknown>): ToolResultField {
  if (raw.type === 'text') {
    const text = boundedString(raw.text, MAX_TEXT)
    return text === null ? { kind: 'refused', code: 'tool-result-field-invalid' } : { kind: 'text', text: displayText(text, MAX_TEXT) }
  }
  if (raw.type === 'key-values') return keyValuesField(raw)
  if (raw.type === 'table') return tableField(raw)
  if (raw.type === 'link') {
    const label = boundedString(raw.label, MAX_NAME)
    const url = boundedString(raw.url, 2048)
    if (label === null || url === null) return { kind: 'refused', code: 'tool-result-field-invalid' }
    const reading = readExternalUrl(url)
    // The layout stays renderable; the entry does not — and it is never replaced by a guess.
    return reading.ok
      ? { kind: 'link', label: displayText(label, MAX_NAME), host: reading.host, url: reading.url }
      : { kind: 'refused', code: reading.code }
  }
  return { kind: 'refused', code: 'tool-result-field-invalid' }
}

export function createToolResults(deps: ToolResultsDeps): ToolResultsStore {
  const imageFieldOf = (raw: Record<string, unknown>): ToolResultField => {
    const artifactId = boundedString(raw.artifactId, 160)
    if (artifactId === null) return { kind: 'refused', code: 'tool-result-field-invalid' }
    const record = deps.artifactRecord(artifactId)
    // Permission home = the 015 store: only a ready image of this run gets an entry; the byte
    // read still goes through the preview's own version-checked open.
    if (record === undefined || record.kind !== 'image' || record.state !== 'ready') {
      return { kind: 'refused', code: 'tool-result-image-not-permitted' }
    }
    return { kind: 'image', name: displayText(record.name, MAX_NAME), artifactId: record.artifactId, version: record.version }
  }

  const viewOf = (raw: unknown): ToolResultView | ToolResultUnsupportedView | null => {
    if (!isRecord(raw)) return null
    const resultId = boundedString(raw.resultId, 160)
    const tool = boundedString(raw.tool, MAX_TOOL)
    const rawTitle = boundedString(raw.title, MAX_TITLE)
    if (resultId === null || tool === null || rawTitle === null) return null
    const title = displayText(rawTitle, MAX_TITLE)
    const at = boundedString(raw.at, 80) ?? ''
    // A2: the fold's turn stamp passes through when present; producers that predate it (or the
    // commerce declarations, which carry no turn fact) read as null — never inferred.
    const turn = typeof raw.turn === 'number' && Number.isSafeInteger(raw.turn) ? raw.turn : null
    // T-W6-01: structured business payloads take their own guarded slot. A malformed payload is
    // a renderable fallback field, never a partially-shaped card and never a vanished row.
    const structured = structuredBusinessOf(raw)
    if (structured !== null) {
      if ('card' in structured) {
        return { resultId, tool, title, at, turn, state: 'read', fields: [], businessCard: sellerBusinessCard(structured.card) }
      }
      return { resultId, tool, title, at, turn, state: 'read', fields: [fallbackOf(raw, structured.reason)] }
    }
    const supported = raw.type === 'text' || raw.type === 'key-values' || raw.type === 'table' || raw.type === 'link' || raw.type === 'image'
    if (supported) {
      const field = raw.type === 'image' ? imageFieldOf(raw) : fieldOf(raw)
      // Batch C / T11: a link declaration may still carry a bounded body (the `web_fetch`
      // read-out): the card is link + text, not link instead of the fetched content.
      const body = raw.type === 'link' ? boundedString(raw.text, MAX_TEXT) : null
      const fields = body === null || body === '' ? [field] : [field, { kind: 'text' as const, text: displayText(body, MAX_TEXT) }]
      return { resultId, tool, title, at, turn, state: 'read', fields }
    }
    // Anything else: refused by the declared name — shown as such, never approximated.
    const declaredType = boundedString(raw.type, MAX_NAME)
    return { resultId, tool, title, at, turn, state: 'unsupported', declaredType: declaredType === null ? '未知' : displayText(declaredType, MAX_NAME) }
  }

  return {
    list() {
      const source = deps.declarations
      if (source === undefined) return { state: 'unavailable', reason: 'tool-results-provider-unavailable' }
      let raws: readonly unknown[]
      try {
        raws = source()
      } catch {
        return { state: 'unavailable', reason: 'tool-results-read-failed' }
      }
      const results: (ToolResultView | ToolResultUnsupportedView)[] = []
      for (const raw of raws.slice(0, MAX_RESULTS)) {
        const view = viewOf(raw)
        if (view !== null) results.push(view)
      }
      return { state: 'read', results }
    },
  }
}
