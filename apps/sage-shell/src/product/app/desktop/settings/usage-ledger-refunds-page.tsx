/** Wave U3 (ADR-0715): A13b Usage Ledger & Refunds sub-view under A13 Usage & Billing. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { encodeCsvUtf8BomBytes, ensureCsvUtf8Bom } from '../../../../base/csv-bom.js'
import {
  buildUsageLedgerCsv,
  fetchDesktopUsageLedger,
  type UsageLedgerEntryDTO,
  type UsageLedgerSnapshotDTO,
} from '../client/commerce-closure-parsers.js'
import { StatusDot } from '../ui/atelier-primitives.js'
import { Button } from '../ui/button.js'
import { explainRefusal } from '../ui/reason-copy.js'

export type UsageLedgerRefreshResult = { readonly ok: boolean; readonly error?: string | null }

export function useUsageLedgerSubView(options: {
  readonly initialSubView: 'overview' | 'ledger'
  readonly cloudSyncEnabled: boolean
  readonly usageLedger?: UsageLedgerSnapshotDTO | null
}) {
  const [subView, setSubView] = useState<'overview' | 'ledger'>(() => (
    options.initialSubView === 'ledger' || consumePendingUsageLedgerOpen() ? 'ledger' : 'overview'
  ))
  const [liveLedger, setLiveLedger] = useState<UsageLedgerSnapshotDTO | null>(() => options.usageLedger ?? null)
  const [nextOffset, setNextOffset] = useState<number | null>(null)
  const [ledgerLoading, setLedgerLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [ledgerError, setLedgerError] = useState<string | null>(null)
  useEffect(() => {
    if (options.usageLedger != null) setLiveLedger(options.usageLedger)
  }, [options.usageLedger])
  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const onOpenLedger = (): void => { consumePendingUsageLedgerOpen(); setSubView('ledger') }
    window.addEventListener('sage:open-usage-ledger', onOpenLedger)
    return () => { window.removeEventListener('sage:open-usage-ledger', onOpenLedger) }
  }, [])
  const refresh = useCallback(async (signal?: AbortSignal): Promise<UsageLedgerRefreshResult> => {
    setLedgerLoading(true)
    setLedgerError(null)
    const outcome = await fetchDesktopUsageLedger(signal, 0)
    if (signal?.aborted) return { ok: false, error: null }
    setLedgerLoading(false)
    if (outcome.kind === 'read') {
      setLiveLedger(outcome.snapshot)
      setNextOffset(outcome.snapshot.nextOffset ?? null)
      return { ok: true, error: null }
    }
    if (outcome.kind === 'empty') { setNextOffset(null); return { ok: true, error: null } }
    const msg = explainRefusal('用量明细暂时未能同步', outcome.code)
    setLedgerError(msg)
    return { ok: false, error: msg }
  }, [])
  const loadMore = useCallback(async (): Promise<UsageLedgerRefreshResult> => {
    if (loadingMore || nextOffset === null) return { ok: false, error: null }
    setLoadingMore(true)
    const outcome = await fetchDesktopUsageLedger(undefined, nextOffset)
    setLoadingMore(false)
    if (outcome.kind !== 'read') {
      const msg = outcome.kind === 'unavailable' ? explainRefusal('加载更多流水失败', outcome.code) : '没有更多流水了。'
      setLedgerError(msg)
      return { ok: false, error: msg }
    }
    const snap = outcome.snapshot
    setNextOffset(snap.nextOffset ?? null)
    setLiveLedger((prev) => {
      if (prev === null) return snap
      const seen = new Set(prev.entries.map((e) => e.entryId))
      const entries = [...prev.entries, ...snap.entries.filter((e) => !seen.has(e.entryId))]
      const sum = entries.reduce((acc, e) => (e.kind === 'refund' && e.creditsDelta !== null ? acc + e.creditsDelta : acc), 0)
      const base = snap.summary.refundedCredits ?? prev.summary.refundedCredits
      return { ...snap, entries, summary: { ...snap.summary, refundedCredits: base === null && sum === 0 ? null : Math.max(base ?? 0, sum) } }
    })
    return { ok: true, error: null }
  }, [loadingMore, nextOffset])
  useEffect(() => {
    if (subView !== 'ledger' || !options.cloudSyncEnabled || options.usageLedger != null) return
    const controller = new AbortController()
    void refresh(controller.signal)
    return () => { controller.abort() }
  }, [subView, options.cloudSyncEnabled, options.usageLedger, refresh])
  return { subView, setSubView, snapshot: liveLedger ?? options.usageLedger ?? null, loading: ledgerLoading, loadingMore, nextOffset, error: ledgerError, refresh, loadMore }
}

export type UsageLedgerFilterId = 'all' | 'charge' | 'reserve' | 'refund_release'

let pendingOpenUsageLedger = false

export function requestOpenUsageLedger(): void {
  pendingOpenUsageLedger = true
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sage:open-usage-ledger'))
  }
}

export function consumePendingUsageLedgerOpen(): boolean {
  if (!pendingOpenUsageLedger) return false
  pendingOpenUsageLedger = false
  return true
}

const FILTER_OPTIONS: ReadonlyArray<{ readonly id: UsageLedgerFilterId; readonly label: string }> = [
  { id: 'all', label: '全部流水' },
  { id: 'charge', label: '任务扣费' },
  { id: 'reserve', label: '预留结算中' },
  { id: 'refund_release', label: '已退回（取消/申诉）' },
]

function matchesFilter(entry: UsageLedgerEntryDTO, filter: UsageLedgerFilterId): boolean {
  if (filter === 'all') return true
  if (filter === 'charge') return entry.kind === 'charge' || entry.kind === 'trial'
  if (filter === 'reserve') return entry.kind === 'reserve'
  return entry.kind === 'refund' || entry.kind === 'release'
}

function statusTone(entry: UsageLedgerEntryDTO): 'success' | 'warning' | 'neutral' {
  if (entry.kind === 'refund' || entry.kind === 'release') return 'success'
  if (entry.kind === 'reserve') return 'warning'
  return 'neutral'
}

function formatSummaryCredits(value: number | null, prefix = ''): string {
  if (value === null || !Number.isFinite(value)) return '—'
  return `${prefix}${value.toLocaleString('en-US')} credits`
}

export interface UsageLedgerRefundsPageProps {
  readonly snapshot: UsageLedgerSnapshotDTO | null
  readonly loading?: boolean
  readonly loadingMore?: boolean
  readonly hasMore?: boolean
  readonly unavailableNote?: string | null
  readonly onBack: () => void
  readonly onRefresh?: () => Promise<UsageLedgerRefreshResult> | void
  readonly onLoadMore?: () => Promise<UsageLedgerRefreshResult> | void
  readonly onExportCsv?: (csv: string, count: number) => void
}

export function UsageLedgerRefundsPage({
  snapshot,
  loading = false,
  loadingMore = false,
  hasMore,
  unavailableNote = null,
  onBack,
  onRefresh,
  onLoadMore,
  onExportCsv,
}: UsageLedgerRefundsPageProps): ReactNode {
  const [filter, setFilter] = useState<UsageLedgerFilterId>('all')
  const [exportNote, setExportNote] = useState<string | null>(null)
  const [exportBusy, setExportBusy] = useState(false)
  const [refreshBusy, setRefreshBusy] = useState(false)
  const filterGroupRef = useRef<HTMLDivElement>(null)
  const filterBtnRefs = useRef<Array<HTMLButtonElement | null>>([])
  const [pillThumb, setPillThumb] = useState<{ readonly left: number; readonly width: number }>({ left: 0, width: 0 })

  useLayoutEffect(() => {
    const measure = (): void => {
      const idx = FILTER_OPTIONS.findIndex((opt) => opt.id === filter)
      const activeEl = idx >= 0 ? filterBtnRefs.current[idx] : null
      if (activeEl !== null && activeEl !== undefined && activeEl.offsetWidth > 0) {
        const nextLeft = activeEl.offsetLeft
        const nextWidth = activeEl.offsetWidth
        setPillThumb((prev) => (prev.left === nextLeft && prev.width === nextWidth ? prev : { left: nextLeft, width: nextWidth }))
      } else {
        setPillThumb((prev) => (prev.width === 0 ? prev : { left: 0, width: 0 }))
      }
    }
    measure()
    if (typeof ResizeObserver === 'undefined' || filterGroupRef.current === null) return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(filterGroupRef.current)
    const idx = FILTER_OPTIONS.findIndex((opt) => opt.id === filter)
    const activeEl = idx >= 0 ? filterBtnRefs.current[idx] : null
    if (activeEl !== null && activeEl !== undefined) observer.observe(activeEl)
    return () => observer.disconnect()
  }, [filter])
  const pillReady = pillThumb.width > 0

  const summary = snapshot?.summary ?? null
  const syncReady = !loading && summary !== null && summary.syncComplete
  const showLoadMore = !loading && (hasMore ?? (summary !== null && !summary.syncComplete))
  const allEntries = snapshot?.entries ?? []
  const filteredEntries = useMemo(
    () => allEntries.filter((entry) => matchesFilter(entry, filter)),
    [allEntries, filter],
  )
  const runRefresh = async (): Promise<void> => {
    if (onRefresh === undefined || refreshBusy) return
    setRefreshBusy(true)
    setExportNote(null)
    try {
      const outcome = await onRefresh()
      if (outcome !== undefined && !outcome.ok) {
        setExportNote(outcome.error ?? '用量明细刷新失败，请稍后重试。')
        return
      }
      setExportNote('已刷新用量明细。')
    } finally {
      setRefreshBusy(false)
    }
  }

  const handleExportCsv = (): void => {
    if (exportBusy || filteredEntries.length === 0) return
    setExportBusy(true)
    try {
      const csv = ensureCsvUtf8Bom(buildUsageLedgerCsv(filteredEntries))
      onExportCsv?.(csv, filteredEntries.length)
      if (typeof document !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        try {
          const bomBytes = new Uint8Array(encodeCsvUtf8BomBytes(csv))
          const blob = new Blob([bomBytes], { type: 'text/csv;charset=utf-8' })
          const href = URL.createObjectURL(blob)
          const link = document.createElement('a')
          link.href = href
          link.download = 'sage-usage-ledger.csv'
          link.click()
          setTimeout(() => URL.revokeObjectURL(href), 1000)
        } catch {
          // Non-browser test environments may not support Blob download links.
        }
      }
      setExportNote(`已导出明细 CSV（共 ${String(filteredEntries.length)} 条记录）。`)
    } finally {
      setExportBusy(false)
    }
  }

  return (
    <section
      className="welcome-content partition-page usage-page"
      aria-label="用量明细与退款记录"
      data-u3-screen="a13b"
      style={{ gap: '12px', paddingTop: '16px', paddingBottom: '48px' }}
    >
      <nav className="u3-breadcrumb" aria-label="账单层级路径">
        <button type="button" className="text-button" onClick={onBack}>用量与账单</button>
        <span aria-hidden="true">/</span>
        <span>用量明细与退款记录</span>
      </nav>

      <div className="usage-section-head">
        <div>
          <h1>用量明细与退款记录</h1>
          <p className="page-note ds1-num">
            {summary !== null
              ? `${summary.periodLabel} · ${summary.accountLabel}`
              : '正在同步云端账单明细 · 实际扣费以云端账户为准'}
          </p>
        </div>
        <div className="sg-row-actions">
          {onRefresh !== undefined ? (
            <Button
              variant="ghost"
              busy={refreshBusy}
              busyLabel="刷新中…"
              onClick={() => { void runRefresh() }}
            >
              刷新明细
            </Button>
          ) : null}
          <Button
            variant="secondary"
            busy={exportBusy}
            busyLabel="提交中…"
            disabled={filteredEntries.length === 0}
            onClick={handleExportCsv}
          >
            导出明细 CSV
          </Button>
        </div>
      </div>

      {exportNote !== null ? (
        <p className="page-note" role="status" data-testid="a13b-export-status">{exportNote}</p>
      ) : null}
      {unavailableNote !== null ? (
        <div className="ds1-banner" data-tone="warning" role="status">
          <span className="ds1-banner-copy">{unavailableNote}</span>
          {onRefresh !== undefined ? (
            <div className="ds1-banner-actions">
              <button type="button" className="text-button" onClick={() => { void runRefresh() }}>重试</button>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="u3-kpi-grid" aria-label="本期额度汇总" data-sync-ready={syncReady ? 'true' : 'false'}>
        {([
          ['本期实扣', 'a13b-spent', syncReady ? formatSummaryCredits(summary.spentCredits) : '—', false],
          ['预留中（运行中）', 'a13b-reserved', syncReady ? formatSummaryCredits(summary.reservedCredits) : '—', false],
          ['申诉 / 异常退回', 'a13b-refunded', syncReady ? formatSummaryCredits(summary.refundedCredits, summary.refundedCredits !== null && summary.refundedCredits > 0 ? '+' : '') : '—', syncReady && summary.refundedCredits !== null && summary.refundedCredits > 0],
          ['共享池可用余额', 'a13b-available', syncReady ? formatSummaryCredits(summary.availableCredits) : '—', false],
        ] as const).map(([label, testId, val, refundPositive]) => (
          <div key={testId} className="u3-kpi-tile">
            <span>{label}</span>
            {loading
              ? <div className="ds1-skeleton-line is-short" aria-label="加载中" />
              : <strong className="ds1-num" data-testid={testId} data-refund-positive={refundPositive ? 'true' : undefined}>{val}</strong>}
          </div>
        ))}
      </div>

      <div className="u3-filter-bar">
        <div
          ref={filterGroupRef}
          className="sg-segmented u3-filter-segmented"
          role="group"
          aria-label="流水筛选"
          data-sliding-ready={pillReady ? 'true' : undefined}
        >
          <span
            className="sg-segmented-thumb"
            aria-hidden="true"
            style={pillReady ? { transform: `translateX(${String(pillThumb.left)}px)`, width: `${String(pillThumb.width)}px` } : { width: 0 }}
          />
          {FILTER_OPTIONS.map((opt, index) => (
            <button
              key={opt.id}
              ref={(node) => { filterBtnRefs.current[index] = node }}
              type="button"
              className={`sg-segmented-item sg-choice-chip${filter === opt.id ? ' is-selected' : ''}`}
              aria-pressed={filter === opt.id}
              onClick={() => setFilter(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <span className="usage-kpi-sub ds1-num" data-testid="a13b-count">
          {`共 ${String(filteredEntries.length)} 条记录`}
        </span>
      </div>

      {loading ? (
        <div className="ds1-skeleton-card" role="status" aria-label="正在加载账单明细">
          <div className="ds1-skeleton-line" />
          <div className="ds1-skeleton-line is-short" />
          <div className="ds1-skeleton-line" />
        </div>
      ) : filteredEntries.length === 0 ? (
        <div className="usage-section-card" role="status">
          <p className="page-note">当前筛选条件下暂无流水记录。</p>
        </div>
      ) : (
        <section className="usage-section-card u3-ledger-sheet" aria-label="流水明细表">
          <table className="usage-table u3-ledger-table">
            <thead>
              <tr>
                <th scope="col">时间 / 流水号</th>
                <th scope="col">任务与计费说明</th>
                <th scope="col">状态</th>
                <th scope="col" className="is-num">额度变动</th>
              </tr>
            </thead>
            <tbody>
              {filteredEntries.map((row) => (
                <tr key={row.entryId} data-ledger-kind={row.kind}>
                  <td className="ds1-num">
                    <div>{row.occurredAt}</div>
                    <div className="u3-ledger-sub">{row.referenceNo}</div>
                  </td>
                  <td>
                    <div><strong>{row.title}</strong></div>
                    {row.detail !== '' ? <div className="u3-ledger-sub">{row.detail}</div> : null}
                  </td>
                  <td>
                    <StatusDot tone={statusTone(row)} label={row.statusLabel} />
                  </td>
                  <td className="is-num ds1-num">
                    <strong className={row.kind === 'refund' || row.kind === 'release' ? 'u3-ledger-delta-refund' : undefined}>
                      {row.creditsDisplay}
                    </strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {showLoadMore ? (
            <div className="sg-row-actions u3-ledger-foot">
              <span className="page-note">流水较多，当前仅加载前部分记录。</span>
              <Button variant="secondary" busy={loadingMore} busyLabel="加载中…" data-testid="a13b-load-more" disabled={onLoadMore === undefined} onClick={() => { void onLoadMore?.() }}>加载更多流水</Button>
            </div>
          ) : null}
        </section>
      )}
    </section>
  )
}
