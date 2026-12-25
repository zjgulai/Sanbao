/** Wave U3 (ADR-0715): A13b Usage Ledger & Refunds sub-view under A13 Usage & Billing. */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  buildUsageLedgerCsv,
  fetchDesktopUsageLedger,
  type UsageLedgerEntryDTO,
  type UsageLedgerSnapshotDTO,
} from '../client/commerce-closure-parsers.js'
import { Button } from '../ui/button.js'
import { explainRefusal } from '../ui/reason-copy.js'

export function useUsageLedgerSubView(options: {
  readonly initialSubView: 'overview' | 'ledger'
  readonly cloudSyncEnabled: boolean
  readonly usageLedger?: UsageLedgerSnapshotDTO | null
}) {
  const [subView, setSubView] = useState<'overview' | 'ledger'>(() => (
    options.initialSubView === 'ledger' || consumePendingUsageLedgerOpen() ? 'ledger' : 'overview'
  ))
  const [liveLedger, setLiveLedger] = useState<UsageLedgerSnapshotDTO | null>(() => options.usageLedger ?? null)
  const [ledgerLoading, setLedgerLoading] = useState(false)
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
  const refresh = useCallback(async (signal?: AbortSignal) => {
    setLedgerLoading(true)
    setLedgerError(null)
    const outcome = await fetchDesktopUsageLedger(signal)
    if (signal?.aborted) return
    setLedgerLoading(false)
    if (outcome.kind === 'read') setLiveLedger(outcome.snapshot)
    else if (outcome.kind === 'unavailable') setLedgerError(explainRefusal('用量明细暂时未能同步', outcome.code))
  }, [])
  useEffect(() => {
    if (subView !== 'ledger' || !options.cloudSyncEnabled || options.usageLedger != null) return
    const controller = new AbortController()
    void refresh(controller.signal)
    return () => { controller.abort() }
  }, [subView, options.cloudSyncEnabled, options.usageLedger, refresh])
  return { subView, setSubView, snapshot: liveLedger ?? options.usageLedger ?? null, loading: ledgerLoading, error: ledgerError, refresh }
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
  readonly unavailableNote?: string | null
  readonly onBack: () => void
  readonly onRefresh?: () => void
  readonly onExportCsv?: (csv: string, count: number) => void
}

export function UsageLedgerRefundsPage({
  snapshot,
  loading = false,
  unavailableNote = null,
  onBack,
  onRefresh,
  onExportCsv,
}: UsageLedgerRefundsPageProps): ReactNode {
  const [filter, setFilter] = useState<UsageLedgerFilterId>('all')
  const [exportNote, setExportNote] = useState<string | null>(null)
  const [exportBusy, setExportBusy] = useState(false)

  const summary = snapshot?.summary ?? null
  const syncReady = !loading && summary !== null && summary.syncComplete
  const allEntries = snapshot?.entries ?? []
  const filteredEntries = useMemo(
    () => allEntries.filter((entry) => matchesFilter(entry, filter)),
    [allEntries, filter],
  )

  const handleExportCsv = (): void => {
    if (exportBusy || filteredEntries.length === 0) return
    setExportBusy(true)
    try {
      const csv = buildUsageLedgerCsv(filteredEntries)
      onExportCsv?.(csv, filteredEntries.length)
      if (typeof document !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        try {
          const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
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
              onClick={() => {
                onRefresh()
                setExportNote(`已刷新用量明细（共 ${String(filteredEntries.length)} 条记录）。`)
              }}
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
              <button type="button" className="text-button" onClick={onRefresh}>重试</button>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="u3-kpi-grid" aria-label="本期额度汇总" data-sync-ready={syncReady ? 'true' : 'false'}>
        {([
          ['本期实扣', 'a13b-spent', syncReady ? formatSummaryCredits(summary.spentCredits) : '—'],
          ['预留中（运行中）', 'a13b-reserved', syncReady ? formatSummaryCredits(summary.reservedCredits) : '—'],
          ['申诉 / 异常退回', 'a13b-refunded', syncReady ? formatSummaryCredits(summary.refundedCredits, summary.refundedCredits !== null && summary.refundedCredits > 0 ? '+' : '') : '—'],
          ['共享池可用余额', 'a13b-available', syncReady ? formatSummaryCredits(summary.availableCredits) : '—'],
        ] as const).map(([label, testId, val]) => (
          <div key={testId} className="u3-kpi-tile">
            <span>{label}</span>
            {loading ? <div className="ds1-skeleton-line is-short" aria-label="加载中" /> : <strong className="ds1-num" data-testid={testId}>{val}</strong>}
          </div>
        ))}
      </div>

      <div className="u3-filter-bar" role="group" aria-label="流水筛选">
        <div className="sg-row-actions">
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className="sg-choice-chip"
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
        <section className="usage-section-card" aria-label="流水明细表">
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
                    <span className="u3-status-pill" data-tone={statusTone(row)}>{row.statusLabel}</span>
                  </td>
                  <td className="is-num ds1-num">
                    <strong>{row.creditsDisplay}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </section>
  )
}
