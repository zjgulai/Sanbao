import { useMemo, useRef, useState, type ReactNode } from 'react'

import { encodeCsvUtf8BomBytes, ensureCsvUtf8Bom } from '../../../../base/csv-bom.js'
import type { EvidenceOccurrenceRef, MarketInsightItemDTO } from '../../../../domain/evo-contracts.js'
import { StatusDot, type StatusDotTone } from '../ui/atelier-primitives.js'

/**
 * UI-T17 (T-W3-02, Stitch A08d / 98-S3 / 109): market insight four-level evidence isolation.
 *
 * Every item declares its own evidence level; the card never upgrades a claim:
 *  - `high_confidence` — green rule, cross-source wording;
 *  - `supported_by_cases` — neutral rule, `N=x` rendered from `caseCount` (absent = 未注明);
 *  - `speculative` — amber rule plus an explicit model-inference warning;
 *  - `conflict` — danger rule and a two-column 1px-gutter comparison.
 *
 * Clicking an `occurrenceRef` highlights the matching source card. When the source is not in the
 * current view (`visibleDocIds`), the chip degrades to a visible 「查看原文档」 entry instead of
 * failing silently.
 */

const EVIDENCE_TONE: Readonly<Record<MarketInsightItemDTO['evidenceLevel'], StatusDotTone>> = {
  high_confidence: 'success',
  supported_by_cases: 'neutral',
  speculative: 'warning',
  conflict: 'danger',
}

function evidenceLabel(item: MarketInsightItemDTO): string {
  if (item.evidenceLevel === 'high_confidence') return '高置信 · 多渠道交叉印证'
  if (item.evidenceLevel === 'supported_by_cases') {
    return item.caseCount === undefined ? '少量案例支撑 · N 未注明' : `少量案例支撑 · N=${String(item.caseCount)}`
  }
  if (item.evidenceLevel === 'speculative') return '经验推测 · 尚无实证抓取支撑'
  return '来源结论冲突 · 双栏对照'
}

function refKey(ref: EvidenceOccurrenceRef): string {
  return `${ref.docId}:${ref.revisionId ?? ''}:${ref.lineRange === undefined ? '' : ref.lineRange.join('-')}`
}

function refOrdinal(n: number): string {
  return `引用 ${String(n)}`
}

export interface MarketInsightsCardProps {
  readonly items: readonly MarketInsightItemDTO[]
  /** Documents whose full text is loaded in the current view; absent = every ref is locatable. */
  readonly visibleDocIds?: ReadonlySet<string>
  readonly inStage?: boolean | undefined
  readonly onOpenDocument?: (docId: string) => void
  readonly onOpenDocumentRef?: (ref: EvidenceOccurrenceRef) => void
  readonly onLocateSource?: (ref: EvidenceOccurrenceRef, ordinal: number) => void
  readonly onExportCsv?: (csv: string, bytes: Uint8Array) => void
  readonly title?: string
}

function insightCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/u.test(raw) ? `'${raw}` : raw
  return /[",\r\n]/u.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

export function MarketInsightsCard({ items, visibleDocIds, inStage, onOpenDocument, onOpenDocumentRef, onLocateSource, onExportCsv, title = '市场洞察' }: MarketInsightsCardProps): ReactNode {
  const [highlighted, setHighlighted] = useState<string | null>(null)
  const refNodes = useRef(new Map<string, HTMLElement>())

  const references = useMemo(() => {
    const seen = new Map<string, { readonly ref: EvidenceOccurrenceRef, readonly n: number }>()
    for (const item of items) {
      for (const ref of item.occurrenceRefs) {
        const key = refKey(ref)
        if (!seen.has(key)) seen.set(key, { ref, n: seen.size + 1 })
      }
    }
    return [...seen.entries()].map(([key, entry]) => ({ key, ...entry }))
  }, [items])
  const ordinalOf = useMemo(() => new Map(references.map((entry) => [entry.key, entry.n])), [references])

  if (items.length === 0) return null

  const isLocatable = (docId: string): boolean => visibleDocIds === undefined || visibleDocIds.has(docId)

  const focusRef = (key: string, ref: EvidenceOccurrenceRef, n: number): void => {
    setHighlighted(key)
    const node = refNodes.current.get(key)
    node?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
    onLocateSource?.(ref, n)
  }

  const handleExportComparisonCsv = (): void => {
    const header = ['洞察ID', '证据等级', '案例数', '核心结论', '冲突说明A', '冲突说明B', '引用来源'].map(insightCsvCell).join(',')
    const rows = items.map((item) => [
      item.insightId,
      evidenceLabel(item),
      item.caseCount === undefined ? '' : String(item.caseCount),
      item.claimText,
      item.conflictingClaims?.[0] ?? '',
      item.conflictingClaims?.[1] ?? '',
      item.occurrenceRefs.map((ref) => ref.docTitle).join(' | '),
    ].map(insightCsvCell).join(','))
    const csv = ensureCsvUtf8Bom([header, ...rows].join('\r\n'))
    const bytes = new Uint8Array(encodeCsvUtf8BomBytes(csv))
    onExportCsv?.(csv, bytes)
    if (typeof document !== 'undefined' && typeof Blob !== 'undefined' && typeof URL.createObjectURL === 'function') {
      try {
        const href = URL.createObjectURL(new Blob([bytes], { type: 'text/csv;charset=utf-8' }))
        const link = document.createElement('a')
        link.href = href
        link.download = 'market-insights-comparison.csv'
        link.click()
        setTimeout(() => URL.revokeObjectURL(href), 1000)
      } catch {
        // Non-browser test environments may not support Blob downloads.
      }
    }
  }

  return <section className="market-insights-card" data-node-kind="market-insights" data-in-stage={inStage ? 'true' : undefined} aria-label="市场洞察">
    <header className="market-insights-head">
      <strong>{title}</strong>
      <span className="market-insights-hint">点击引用标签，右侧参考源定位高亮</span>
      <button type="button" className="text-button" data-action="export-insights-csv" onClick={handleExportComparisonCsv}>
        导出对照表 CSV
      </button>
    </header>
    <div className="market-insights-layout">
      <div className="market-insights-list">
        {items.map((item) => {
          const tone = EVIDENCE_TONE[item.evidenceLevel]
          return <article className="market-insight-item" key={item.insightId}
            data-insight-id={item.insightId}
            data-evidence-level={item.evidenceLevel}
            data-tone={tone}>
            <div className="market-insight-head">
              <span className="market-evidence-badge" data-tone={tone}>
                <StatusDot tone={tone} label={evidenceLabel(item)} />
              </span>
            </div>
            <p className="market-insight-claim">{item.claimText}</p>
            {item.evidenceLevel === 'speculative'
              ? <p className="market-insight-speculative" role="note">此条为经验推测，知识库中尚无实证抓取支撑，请先核实再采用。</p>
              : null}
            {item.evidenceLevel === 'conflict'
              ? item.conflictingClaims === undefined
                ? <p className="market-conflict-missing">来源结论冲突内容尚未载入。</p>
                : <div className="market-conflict" data-conflict-gutter="1px">
                  <div className="market-conflict-side" data-conflict-side="a">{item.conflictingClaims[0]}</div>
                  <div className="market-conflict-side" data-conflict-side="b">{item.conflictingClaims[1]}</div>
                </div>
              : null}
            {item.occurrenceRefs.length === 0
              ? <p className="market-ref-empty">本条没有引用来源。</p>
              : <div className="market-ref-chips">
                {item.occurrenceRefs.map((ref) => {
                  const key = refKey(ref)
                  const n = ordinalOf.get(key) ?? 0
                  if (isLocatable(ref.docId)) {
                    return <button type="button" className="market-ref-chip" key={key}
                      data-ref-key={key}
                      aria-label={`定位来源 ${refOrdinal(n)} ${ref.docTitle}`}
                      onClick={() => { focusRef(key, ref, n) }}>
                      {`定位来源 ${refOrdinal(n)}`}
                    </button>
                  }
                  const canOpen = onOpenDocumentRef !== undefined || onOpenDocument !== undefined
                  const lineSuffix = ref.lineRange === undefined ? '' : `（第 ${String(ref.lineRange[0])}–${String(ref.lineRange[1])} 行）`
                  const shortLineTag = ref.lineRange === undefined ? '' : ` L${String(ref.lineRange[0])}–${String(ref.lineRange[1])}`
                  return <button type="button" className="market-ref-chip market-ref-outside" key={key}
                    data-ref-key={key} data-ref-outside="true"
                    disabled={!canOpen}
                    title={!canOpen ? '原文档入口尚未接入' : `打开原文档 ${ref.docTitle}${lineSuffix}`}
                    aria-label={`查看原文档 ${ref.docTitle}`}
                    {...(canOpen ? { onClick: () => { if (onOpenDocumentRef !== undefined) onOpenDocumentRef(ref); else onOpenDocument?.(ref.docId) } } : {})}>
                    {`${refOrdinal(n)} · 视窗外 · 查看原文档${shortLineTag}`}
                  </button>
                })}
              </div>}
          </article>
        })}
      </div>

      <aside className="market-ref-panel" aria-label="命中原文段落">
        <div className="market-ref-panel-head">
          <span>命中原文段落</span>
          <span className="market-ref-panel-count">{`已加载 ${String(references.filter((entry) => isLocatable(entry.ref.docId)).length)} 份`}</span>
        </div>
        {references.map(({ key, ref, n }) => <div className="market-ref-card" key={key}
          data-ref-key={key} data-active={highlighted === key ? 'true' : undefined}
          ref={(node) => {
            if (node === null) refNodes.current.delete(key)
            else refNodes.current.set(key, node)
          }}>
          <div className="market-ref-card-head">
            <span className="market-ref-ordinal">{refOrdinal(n)}</span>
            <span className="market-ref-doc">{ref.docTitle}</span>
            {isLocatable(ref.docId) ? null : <span className="market-ref-outside-badge">视窗外</span>}
          </div>
          {ref.lineRange === undefined ? null : <span className="market-ref-lines">{`第 ${String(ref.lineRange[0])}–${String(ref.lineRange[1])} 行`}</span>}
          <p className="market-ref-excerpt">{ref.excerpt}</p>
          {isLocatable(ref.docId) ? null : <button type="button" className="text-button"
            disabled={onOpenDocumentRef === undefined && onOpenDocument === undefined}
            title={ref.lineRange === undefined ? `打开原文档 ${ref.docTitle}` : `打开原文档 ${ref.docTitle}（第 ${String(ref.lineRange[0])}–${String(ref.lineRange[1])} 行）`}
            onClick={onOpenDocumentRef === undefined && onOpenDocument === undefined
              ? undefined
              : () => { if (onOpenDocumentRef !== undefined) onOpenDocumentRef(ref); else onOpenDocument?.(ref.docId) }}>
            {ref.lineRange === undefined ? '查看原文档' : `查看原文档（第 ${String(ref.lineRange[0])}–${String(ref.lineRange[1])} 行）`}
          </button>}
        </div>)}
        {references.length === 0 ? <p className="market-ref-empty">本批洞察没有可定位的来源。</p> : null}
      </aside>
    </div>
  </section>
}
