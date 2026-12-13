/** T-W3-04: the isolated cell-diff review for xlsx deliverables.
 *
 * This page is served by the same privileged document in its own window. It shows exactly what
 * main's engine reported — sheet / cell / change type / value / formula — and the financial
 * red-line rows. Confirmation is the only write; the footer states that the original is untouched
 * until it succeeds, and every refusal keeps the original bytes intact.
 */
import { useEffect, useState, type ReactNode } from 'react'

import type { ExcelCellChange, ExcelDiffReviewView, ExcelRedlineRow } from '../../../../appservice/contracts.js'
import { excelDiffPanelHash } from '../../../contracts.js'
import {
  confirmDesktopExcelDiff,
  openDesktopExcelDiff,
  readDesktopExcelDiff,
} from '../composer/excel-diff.js'
import { excelDiffRefusalText } from '../composer/excel-diff-copy.js'

type Phase = 'loading' | 'ready' | 'confirming' | 'written' | 'refused'

const CHANGE_LABEL: Readonly<Record<ExcelCellChange['changeType'], string>> = {
  added: '新增',
  removed: '删除',
  'value-changed': '值变更',
  'formula-changed': '公式变更',
  'value-and-formula-changed': '值与公式',
}

const REDLINE_STATE_LABEL: Readonly<Record<ExcelRedlineRow['state'], string>> = {
  ok: '通过',
  warn: '越界警告',
  danger: '红线',
  'not-evaluated': '未评估',
}

function shortHash(value: string): string {
  return value.startsWith('sha256:') ? value.slice(7, 19) : value.slice(0, 12)
}

function formulaText(formula: string | null): string {
  if (formula === null) return '—'
  return formula.startsWith('=') ? formula : `=${formula}`
}

function valueText(value: string | null): string {
  if (value === null) return '—'
  return value === '' ? '（空）' : value
}

function parseExcelNumeric(value: string | null): { readonly num: number; readonly isPercent: boolean } | null {
  if (value === null) return null
  const trimmed = value.trim()
  if (trimmed === '') return null
  const isPercent = trimmed.endsWith('%')
  const raw = (isPercent ? trimmed.slice(0, -1) : trimmed).replace(/,/gu, '').trim()
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/u.test(raw)) return null
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? { num: parsed, isPercent } : null
}

function formatDeltaMagnitude(diff: number, isPercent: boolean): string {
  const abs = Math.abs(diff)
  const rounded = Number.isInteger(abs) ? String(abs) : abs.toFixed(2).replace(/\.?0+$/u, '')
  const sign = diff > 0 ? '+' : '−'
  return isPercent ? `${sign}${rounded}pp` : `${sign}${rounded}`
}

export function computeExcelCellDelta(
  oldValue: string | null,
  newValue: string | null,
): { readonly label: string; readonly direction: 'up' | 'down' | 'flat' | 'none' } {
  const prev = parseExcelNumeric(oldValue)
  const next = parseExcelNumeric(newValue)
  if (prev === null || next === null || prev.isPercent !== next.isPercent) {
    return { label: '—', direction: 'none' }
  }
  const diff = next.num - prev.num
  if (Math.abs(diff) < 1e-9) return { label: '0', direction: 'flat' }
  const direction = diff > 0 ? 'up' : 'down'
  const mag = formatDeltaMagnitude(diff, prev.isPercent)
  if (prev.num === 0) return { label: mag, direction }
  const pct = (diff / Math.abs(prev.num)) * 100
  const pctText = `${pct > 0 ? '+' : '−'}${Math.abs(pct).toFixed(1)}%`
  return { label: `${mag} (${pctText})`, direction }
}

function observedText(row: ExcelRedlineRow): string {
  if (row.observed === null) return '未找到可核对数值'
  if (row.rule === 'gross-margin') return `毛利率 ${(row.observed * 100).toFixed(1)}%`
  return `保本 ROAS ${row.observed.toFixed(2)}`
}

function thresholdText(row: ExcelRedlineRow): string {
  if (row.threshold === null) return ''
  return row.rule === 'gross-margin'
    ? ` · 审查底线 ${(row.threshold * 100).toFixed(0)}%`
    : ` · 审查上限 ${row.threshold.toFixed(0)}`
}

function RedlineRows({ rows }: { readonly rows: readonly ExcelRedlineRow[] }): ReactNode {
  if (rows.length === 0) {
    return <p className="excel-diff-empty-redline" role="status">未发现可评估的毛利率或保本 ROAS 标注；没有把它当成通过。</p>
  }
  return <>
    {rows.map((row, index) => (
      <div className="excel-diff-redline" data-state={row.state} key={`${row.rule}:${row.cellRef ?? 'none'}:${String(index)}`}>
        <span className="excel-diff-redline-label">{row.label}{row.cellRef === null ? '' : ` · ${row.cellRef}`}</span>
        <span className="excel-diff-redline-value">{observedText(row)}{thresholdText(row)}{row.regression ? ' · 相对原文件回退' : ''}</span>
        <span className="excel-diff-redline-state">{REDLINE_STATE_LABEL[row.state]}</span>
      </div>
    ))}
  </>
}

export function ExcelDiffPanel({ reviewId }: { readonly reviewId: string }): ReactNode {
  const [phase, setPhase] = useState<Phase>('loading')
  const [review, setReview] = useState<ExcelDiffReviewView | null>(null)
  const [note, setNote] = useState('')
  const [noteTone, setNoteTone] = useState<'danger' | 'success' | 'muted'>('muted')
  const [canReopen, setCanReopen] = useState(false)

  useEffect(() => {
    let cancelled = false
    document.title = '单元格对比 · Sage'
    void readDesktopExcelDiff(reviewId).then((outcome) => {
      if (cancelled) return
      if (outcome.state === 'read') {
        setReview(outcome.review)
        setPhase('ready')
      } else {
        setPhase('refused')
        setNote(excelDiffRefusalText(outcome.code))
        setNoteTone('danger')
      }
    })
    return () => { cancelled = true }
  }, [reviewId])

  const confirm = async (): Promise<void> => {
    if (review === null || phase !== 'ready') return
    setPhase('confirming')
    setNote('')
    const outcome = await confirmDesktopExcelDiff(review.reviewId)
    if (outcome.state === 'written') {
      setPhase('written')
      setNote(outcome.ledger === 'recorded'
        ? `已写回原文件（记录 ${outcome.receiptRef}），事件账本已记录。`
        : `已写回原文件（记录 ${outcome.receiptRef}）；事件账本暂不可用。`)
      setNoteTone('success')
      return
    }
    setPhase('refused')
    setNote(excelDiffRefusalText(outcome.code))
    setNoteTone('danger')
    setCanReopen(true)
  }

  const reopen = async (): Promise<void> => {
    if (review === null) return
    setCanReopen(false)
    setNote('')
    const outcome = await openDesktopExcelDiff({ matterRef: review.matterRef, path: review.path })
    if (outcome.state === 'opened') {
      window.location.hash = excelDiffPanelHash(outcome.review.reviewId)
      window.location.reload()
      return
    }
    setNote(excelDiffRefusalText(outcome.code))
    setNoteTone('danger')
    setCanReopen(true)
  }

  const close = (): void => { window.close() }

  if (review === null) {
    return <div className="sage-desktop excel-diff-window">
      <header className="excel-diff-header">
        <div>
          <h1>单元格对比</h1>
          <p className="excel-diff-file">正在读取审查结果…</p>
        </div>
        <div className="excel-diff-header-actions">
          <button type="button" className="text-button" onClick={close}>关闭</button>
        </div>
      </header>
      {phase === 'refused'
        ? <p className="excel-diff-note" data-tone="danger" role="status">{note}</p>
        : <p className="excel-diff-loading" role="status">正在读取审查结果…</p>}
    </div>
  }

  const changeTotal = Object.values(review.changeCounts).reduce((sum, count) => sum + count, 0)
  const redlineWarnings = review.redlines.filter((row) => row.state === 'warn' || row.state === 'danger').length
  const confirmDisabled = phase !== 'ready'

  return <div className="sage-desktop excel-diff-window">
    <header className="excel-diff-header">
      <div>
        <h1>单元格对比</h1>
        <p className="excel-diff-file">{review.fileName} · {review.path}</p>
        <p className="excel-diff-meta">
          原文件 {String(review.originalBytes)} B · 修改稿 {String(review.draftBytes)} B
          {' · '}<code>{shortHash(review.originalSha256)}</code> → <code>{shortHash(review.draftSha256)}</code>
        </p>
      </div>
      <div className="excel-diff-header-actions">
        <span className="excel-diff-count">{String(changeTotal)} 处变更{review.truncated ? '（已截断显示）' : ''}</span>
        <button type="button" className="text-button" onClick={close}>关闭</button>
      </div>
    </header>

    <section className="excel-diff-redlines" aria-label="财务红线校验">
      <RedlineRows rows={review.redlines} />
    </section>

    <section className="excel-diff-body" aria-label="单元格差异">
      <table className="excel-diff-table">
        <thead>
          <tr>
            <th scope="col">工作表</th>
            <th scope="col">单元格</th>
            <th scope="col">变更</th>
            <th scope="col">原值</th>
            <th scope="col">新值</th>
            <th scope="col">差值 Δ</th>
            <th scope="col">原公式</th>
            <th scope="col">新公式</th>
          </tr>
        </thead>
        <tbody>
          {review.changes.length === 0
            ? <tr><td colSpan={8} className="excel-diff-value is-empty">两个工作簿的单元格值和公式没有差异。</td></tr>
            : review.changes.map((change) => {
              const delta = computeExcelCellDelta(change.oldValue, change.newValue)
              return <tr key={`${change.sheetName}:${change.cellRef}`}>
                <td className="excel-diff-sheet">{change.sheetName}</td>
                <td className="excel-diff-cell-ref">{change.cellRef}</td>
                <td><span className="excel-diff-kind" data-kind={change.changeType}>{CHANGE_LABEL[change.changeType]}</span></td>
                <td className={change.oldValue === null ? 'excel-diff-value is-empty' : 'excel-diff-value'}>{valueText(change.oldValue)}</td>
                <td className={change.newValue === null ? 'excel-diff-value is-empty' : 'excel-diff-value'}>{valueText(change.newValue)}</td>
                <td className="excel-diff-delta" data-delta-dir={delta.direction}>{delta.label}</td>
                <td className="excel-diff-formula">{formulaText(change.oldFormula)}</td>
                <td className="excel-diff-formula">{formulaText(change.newFormula)}</td>
              </tr>
            })}
        </tbody>
      </table>
    </section>

    {note === '' ? null : <p className="excel-diff-note" data-tone={noteTone} role="status">{note}</p>}

    <footer className="excel-diff-footer">
      <p>
        确认前原文件不会被修改。确认时会再次校验修改稿与原文件的 SHA-256；任一不一致即拒绝写回。{redlineWarnings > 0 ? ` 当前有 ${String(redlineWarnings)} 条红线告警，请先核对。` : ''}
      </p>
      <div className="excel-diff-header-actions">
        {canReopen ? <button type="button" className="text-button" onClick={() => { void reopen() }}>重新打开对比</button> : null}
        <button type="button" className="excel-diff-confirm" disabled={confirmDisabled}
          onClick={() => { void confirm() }}>
          {phase === 'confirming' ? '写回中…' : phase === 'written' ? '已写回' : '确认写回原文件'}
        </button>
      </div>
    </footer>
  </div>
}
