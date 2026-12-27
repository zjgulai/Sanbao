import { useMemo, useState, type ReactNode } from 'react'

export interface MultimodalTableColumn {
  readonly key: string
  readonly label: string
  readonly align?: 'left' | 'right' | undefined
  readonly numeric?: boolean | undefined
  readonly format?: 'text' | 'number' | 'percent' | 'currency' | undefined
  readonly currencyPrefix?: string | undefined
  readonly unit?: string | undefined
  readonly bar?: boolean | undefined
  readonly barColorVar?: string | undefined
}
export type MultimodalTableCell = string | number | null | undefined
export type MultimodalTableRow = Readonly<Record<string, MultimodalTableCell>>
export interface MultimodalTableData {
  readonly title?: string | undefined
  readonly subtitle?: string | undefined
  readonly columns: ReadonlyArray<MultimodalTableColumn>
  readonly rows: ReadonlyArray<MultimodalTableRow>
  readonly filterable?: boolean | undefined
  readonly filterPlaceholder?: string | undefined
  readonly wide?: boolean | undefined
}

const BAR_VARS = ['var(--sage-d2)', 'var(--sage-d3)', 'var(--sage-d4)', 'var(--sage-d5)', 'var(--sage-d6)', 'var(--sage-d1)'] as const

export function dispatchMultimodalStage(title: string, customBody: ReactNode, subtitle?: string, summary?: string): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent('sage:open-artifact-stage', { detail: { kind: 'multimodal-stage', title, subtitle, summary, customBody } }))
}

function fmtCell(v: MultimodalTableCell, c: MultimodalTableColumn): string {
  if (v == null || v === '') return '—'
  if (typeof v === 'string') return v
  if (!Number.isFinite(v)) return '—'
  if (c.format === 'percent') return `${v.toFixed(1)}%`
  if (c.format === 'currency') return `${c.currencyPrefix ?? ''}${v.toFixed(2)}`
  const f = Number.isInteger(v) ? v.toLocaleString('en-US') : v.toFixed(2)
  return c.unit ? `${f}${c.unit}` : f
}

function cmpCell(a: MultimodalTableCell, b: MultimodalTableCell): number {
  const ea = a == null || a === '', eb = b == null || b === ''
  if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1
  return typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'zh-CN', { numeric: true })
}

export function MultimodalDataTable({ data, inStage = false, onOpenStage }: { readonly data: MultimodalTableData; readonly inStage?: boolean | undefined; readonly onOpenStage?: (() => void) | undefined }): ReactNode {
  const [sortKey, setSortKey] = useState<string | null>(null)
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')
  const [query, setQuery] = useState('')
  const showWide = !inStage && (data.wide === true || data.columns.length >= 5)

  const maxByCol = useMemo(() => {
    const out: Record<string, number> = {}
    for (const c of data.columns) {
      if (!c.numeric || c.bar === false) continue
      const max = data.rows.reduce((m, r) => typeof r[c.key] === 'number' && Number.isFinite(r[c.key]) ? Math.max(m, Math.abs(r[c.key] as number)) : m, 0)
      if (max > 0) out[c.key] = max
    }
    return out
  }, [data.columns, data.rows])

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    const f = q ? data.rows.filter((r) => data.columns.some((c) => String(r[c.key] ?? '').toLowerCase().includes(q))) : data.rows
    return sortKey ? [...f].sort((a, b) => (sortDir === 'asc' ? 1 : -1) * cmpCell(a[sortKey], b[sortKey])) : f
  }, [data.columns, data.rows, query, sortDir, sortKey])

  const toggle = (k: string) => { if (sortKey !== k) { setSortKey(k); setSortDir('desc') } else setSortDir((d) => d === 'desc' ? 'asc' : 'desc') }
  const open = () => onOpenStage ? onOpenStage() : dispatchMultimodalStage(data.title ?? '数据明细表', <MultimodalDataTable data={data} inStage />, data.subtitle ?? `${data.columns.length} 列 · ${data.rows.length} 行`)
  const hasHead = data.title !== undefined || data.filterable === true || showWide

  return (
    <div className="mm-table-card" data-wide={showWide ? 'true' : undefined}>
      {hasHead && <div className="mm-chart-head">
        <div className="artifact-trigger-main">{data.title && <strong className="artifact-trigger-title">{data.title}</strong>}{data.subtitle && <span className="artifact-trigger-summary">{data.subtitle}</span>}</div>
        {data.filterable && <input type="search" className="mm-table-filter" value={query} placeholder={data.filterPlaceholder ?? '筛选关键词…'} aria-label={data.filterPlaceholder ?? '筛选表格'} onChange={(e) => setQuery(e.target.value)} />}
        {showWide && <button type="button" className="artifact-trigger-cta" onClick={open}><span>在右侧舞台全宽查看 ▸</span></button>}
      </div>}
      <div className="mm-table-wrap">
        <table className="mm-table">
          <thead><tr>{data.columns.map((c) => {
            const on = sortKey === c.key, align = c.align ?? (c.numeric ? 'right' : 'left')
            return <th key={c.key} aria-sort={on ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'} style={{ textAlign: align }}>
              <button type="button" className="mm-table-sort-btn" onClick={() => toggle(c.key)}><span>{c.label}</span><span aria-hidden="true">{on ? (sortDir === 'asc' ? ' ↑' : ' ↓') : ''}</span></button>
            </th>
          })}</tr></thead>
          <tbody>{rows.length === 0 ? <tr><td colSpan={data.columns.length} className="assistant-role-meta">无匹配数据行</td></tr> : rows.map((r, ri) => (
            <tr key={ri}>{data.columns.map((c, ci) => {
              const v = r[c.key], mx = maxByCol[c.key]
              const pct = mx && typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.round((Math.abs(v) / mx) * 100)) : null
              const bg = c.barColorVar ?? (typeof v === 'number' && v < 0 ? 'var(--sage-brand)' : BAR_VARS[ci % 6]!)
              return <td key={c.key} style={{ textAlign: c.align ?? (c.numeric ? 'right' : 'left'), ...(c.numeric ? { fontVariantNumeric: 'tabular-nums' } : {}) }}>
                <span>{fmtCell(v, c)}</span>
                {pct !== null && <span className="mm-bar-track" aria-hidden="true"><span className="mm-bar-fill" style={{ width: `${pct}%`, background: bg }} /></span>}
              </td>
            })}</tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  )
}
