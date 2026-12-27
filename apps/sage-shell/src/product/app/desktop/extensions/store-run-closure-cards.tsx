/** Wave U3 (ADR-0715): DS3-A07f (interrupted_retryable), DS3-A08f (partial_delivery) & DS3-A10c (verdict). */
import { useState, type ReactNode } from 'react'
import type { AppealVerdictDetailDTO } from '../client/commerce-closure-parsers.js'
import { requestOpenUsageLedger } from '../settings/usage-ledger-refunds-page.js'
import { StatusDot } from '../ui/atelier-primitives.js'
import { Button } from '../ui/button.js'

export type ClosureOpResult = void | { readonly ok: boolean; readonly message?: string }
type NoteState = { readonly tone: 'status' | 'error'; readonly text: string } | null
const Kv = ({ rows }: { readonly rows: readonly (readonly [string, string])[] }) => (
  <div className="u3-kv-list">{rows.map(([k, v]) => <div key={k} className="u3-kv-row"><span>{k}</span><span className="ds1-num">{v}</span></div>)}</div>
)
const Note = ({ note }: { readonly note: NoteState }) => note && <p className="control-note" role={note.tone === 'error' ? 'alert' : 'status'}>{note.text}</p>
function useClosureRunner<K extends string>() {
  const [pending, setPending] = useState<K | null>(null)
  const [note, setNote] = useState<NoteState>(null)
  const run = async (k: K, fn?: () => ClosureOpResult | Promise<ClosureOpResult>) => {
    if (pending || !fn) return
    setPending(k); setNote(null)
    try {
      const r = await fn()
      if (r && r.ok === false) setNote({ tone: 'error', text: r.message ?? '操作未完成。' })
      else if (r?.message) setNote({ tone: 'status', text: r.message })
    } catch (e) { setNote({ tone: 'error', text: e instanceof Error && e.message ? e.message : '操作未完成。' }) }
    finally { setPending(null) }
  }
  return { pending, note, run }
}

export interface StoreInterruptedCachedUnit {
  readonly position: number
  readonly filename: string
  readonly statusLabel: string
}

export interface StoreInterruptedRetryCardProps {
  readonly runId: string
  readonly interruptedTime: string
  readonly interruptedUnitPosition: number
  readonly totalUnits: number
  readonly interruptedFilename: string
  readonly reservedCredits: number
  readonly accountName: string
  readonly cachedUnits: readonly StoreInterruptedCachedUnit[]
  readonly cachedInputCount: number
  readonly busy?: boolean
  readonly allowCancel?: boolean
  readonly onExportDiagnosticLog?: (runId: string) => ClosureOpResult | Promise<ClosureOpResult>
  readonly onCancelAndRelease?: (runId: string) => ClosureOpResult | Promise<ClosureOpResult>
  readonly onRetryFromCheckpoint?: (runId: string) => ClosureOpResult | Promise<ClosureOpResult>
}

export function StoreInterruptedRetryCard({
  runId,
  interruptedTime,
  interruptedUnitPosition,
  totalUnits,
  interruptedFilename,
  reservedCredits,
  accountName,
  cachedUnits,
  cachedInputCount,
  busy = false,
  allowCancel = true,
  onExportDiagnosticLog,
  onCancelAndRelease,
  onRetryFromCheckpoint,
}: StoreInterruptedRetryCardProps): ReactNode {
  const op = useClosureRunner<'retry' | 'cancel' | 'export'>()
  const locked = busy || op.pending !== null

  return (
    <section
      className="sage-chat-card-l2 u3-closure-card voucher-card-s2"
      data-ds3-screen="ds3-a07f"
      data-run-state="interrupted_retryable"
      aria-label="运行中断可免重传续跑"
    >
      <div className="u3-kv-row">
        <strong className="ds1-num"><StatusDot tone="warning" /> {`已完成缓存（${String(cachedUnits.length)} / ${String(totalUnits)} 张）`}</strong>
        <span className="u3-ledger-sub">已本地保存</span>
      </div>

      {cachedUnits.length > 0 ? (
        <ul className="u3-unit-list" aria-label="已缓存审核结果">
          {cachedUnits.map((unit) => (
            <li key={unit.position} className="u3-unit-row">
              <span className="ds1-num">{`${String(unit.position)} · ${unit.filename}`}</span>
              <span className="u3-status-pill" data-tone="success">{unit.statusLabel}</span>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="u3-tone-strip" data-tone="danger" role="alert">
        <div>
          <strong><StatusDot tone="danger" /> {`运行异常中断 · 第 ${String(interruptedUnitPosition)} 张超时`}</strong>
          <div className="ds1-num">{`连接超时 · ${interruptedTime}（详细诊断码已记入本地诊断包）`}</div>
        </div>
        <span className="u3-status-pill" data-tone="danger">运行中断</span>
      </div>

      <p className="control-note">
        {`第 ${String(interruptedUnitPosition)} 张超时；前 ${String(cachedUnits.length)} 张与原图已缓存。`}
      </p>

      <div className="u3-tone-strip voucher-finance-well" data-tone="success" role="status">
        <div>
          <strong className="ds1-num">额度保护已生效：本次中断实扣 0 credits</strong>
          <div className="ds1-num">{`预留 ${String(reservedCredits)} credits 已保护，取消可全退。`}</div>
        </div>
        <span className="u3-status-pill ds1-num" data-tone="success">实扣 0 credits</span>
      </div>

      <Kv rows={[
        ['断点位置', `第 ${interruptedUnitPosition} / ${totalUnits} 张（${interruptedFilename}）· 重试跳过已缓存 ${cachedUnits.length} 张`],
        ['本地缓存文件', `${cachedInputCount} 张原图已锁定（无需重传）`],
      ]} />

      <div className="u3-card-foot">
        <Button variant="ghost" busy={op.pending === 'export'} busyLabel="提交中…" disabled={locked || !onExportDiagnosticLog} onClick={() => { void op.run('export', onExportDiagnosticLog && (() => onExportDiagnosticLog(runId))) }}>导出诊断日志</Button>
        <div className="ds1-quote-actions">
          {allowCancel && onCancelAndRelease && <Button variant="secondary" busy={op.pending === 'cancel'} busyLabel="提交中…" disabled={locked} onClick={() => { void op.run('cancel', () => onCancelAndRelease(runId)) }}>取消并释放预留</Button>}
          <Button variant="primary" busy={op.pending === 'retry'} busyLabel="提交中…" disabled={locked || !onRetryFromCheckpoint} onClick={() => { void op.run('retry', onRetryFromCheckpoint && (() => onRetryFromCheckpoint(runId))) }}>{`免重传立即重试（从第 ${interruptedUnitPosition} 张续跑）`}</Button>
        </div>
      </div>

      <Note note={op.note} />
    </section>
  )
}

export interface StorePartialDeliveryUnit {
  readonly position: number
  readonly filename: string
  readonly summary: string
  readonly qualified: boolean
  readonly chargedCredits: number
  readonly refundedCredits: number
}

export interface StorePartialDeliveryCardProps {
  readonly runId: string
  readonly workflowTitle: string
  readonly appealDeadlineLabel: string
  readonly reservedCredits: number
  readonly chargedCredits: number
  readonly refundedCredits: number
  readonly unitPriceCredits?: number
  readonly units: readonly StorePartialDeliveryUnit[]
  readonly busy?: boolean
  readonly onAppeal?: (runId: string) => void
  readonly onReplaceAndRerun?: (filename: string) => ClosureOpResult | Promise<ClosureOpResult>
  readonly onDownloadQualifiedReport?: (runId: string) => ClosureOpResult | Promise<ClosureOpResult>
}

export function StorePartialDeliveryCard({
  runId,
  workflowTitle,
  appealDeadlineLabel,
  reservedCredits,
  chargedCredits,
  refundedCredits,
  unitPriceCredits,
  units,
  busy = false,
  onAppeal,
  onReplaceAndRerun,
  onDownloadQualifiedReport,
}: StorePartialDeliveryCardProps): ReactNode {
  const op = useClosureRunner<'dl' | 'rr'>()
  const qualifiedCount = units.filter((u) => u.qualified).length
  const unqualifiedUnits = units.filter((u) => !u.qualified)
  const firstUnqualified = unqualifiedUnits[0] ?? null
  const priceLabel = unitPriceCredits !== undefined
    ? `（${unitPriceCredits} credits）`
    : firstUnqualified && firstUnqualified.refundedCredits > 0 ? `（${firstUnqualified.refundedCredits} credits）` : ''
  const locked = busy || op.pending !== null

  return (
    <section
      className="sage-chat-card-l2 u3-closure-card voucher-card-s2"
      data-ds3-screen="ds3-a08f"
      data-run-state="partial_delivery"
      aria-label="部分交付按合格计费"
    >
      <div className="sage-chat-card-head">
        <div>
          <strong className="ds1-num"><StatusDot tone="warning" /> {`已交付 ${String(qualifiedCount)} 张合格报告 · ${String(unqualifiedUnits.length)} 张未合格未计费`}</strong>
          <div className="u3-ledger-sub">{`${workflowTitle} · ${appealDeadlineLabel}`}</div>
        </div>
        <span className="u3-status-pill" data-tone="warning">部分交付</span>
      </div>

      <div className="u3-kpi-grid is-3 voucher-finance-well" aria-label="按合格计费结算">
        {([
          ['原预留额度', `${reservedCredits} credits`],
          [`按合格实扣（${qualifiedCount} 张）`, `${chargedCredits} credits`],
          [`未合格自动退回（${unqualifiedUnits.length} 张）`, `+${refundedCredits} credits`],
        ] as const).map(([k, v]) => <div key={k} className="u3-kpi-tile"><span className="ds1-num">{k}</span><strong className="ds1-num">{v}</strong></div>)}
      </div>

      <ul className="u3-unit-list" aria-label="逐项交付与计费明细">
        {units.map((u) => (
          <li key={u.position} className="u3-unit-row" data-qualified={u.qualified ? 'true' : 'false'}>
            <div>
              <span className="u3-status-pill" data-tone={u.qualified ? 'success' : 'neutral'}>{u.qualified ? '合格交付' : '未计费'}</span>{' '}
              <strong className="ds1-num">{`${u.position} · ${u.filename}`}</strong>
              <div className="u3-ledger-sub">{u.summary}</div>
            </div>
            <span className="ds1-num">{u.qualified ? `实扣 ${u.chargedCredits} credits` : `未计费 · 已退回预留 ${u.refundedCredits} credits`}</span>
          </li>
        ))}
      </ul>

      <div className="u3-card-foot">
        <Button variant="ghost" disabled={locked || !onAppeal} onClick={() => onAppeal?.(runId)}>72 小时内申诉</Button>
        <div className="ds1-quote-actions">
          {firstUnqualified && onReplaceAndRerun && <Button variant="secondary" busy={op.pending === 'rr'} busyLabel="提交中…" disabled={locked} onClick={() => { void op.run('rr', () => onReplaceAndRerun(firstUnqualified.filename)) }}>{`替换${firstUnqualified.filename.replace(/\.[^.]+$/u, '')}并重审${priceLabel}`}</Button>}
          <Button variant="primary" busy={op.pending === 'dl'} busyLabel="提交中…" disabled={locked || !onDownloadQualifiedReport} onClick={() => { void op.run('dl', onDownloadQualifiedReport && (() => onDownloadQualifiedReport(runId))) }}>{`下载 ${qualifiedCount} 份合格报告与汇总表`}</Button>
        </div>
      </div>

      <Note note={op.note} />
    </section>
  )
}

export type AppealVerdictViewMode = 'both' | 'approved' | 'rejected'

export interface StoreAppealVerdictDualCardProps {
  readonly appealNumber: string
  readonly verdict?: AppealVerdictDetailDTO | null
  readonly approved?: AppealVerdictDetailDTO
  readonly rejected?: AppealVerdictDetailDTO
  readonly initialMode?: AppealVerdictViewMode
  readonly onOpenRefundLedger?: () => void
  readonly onDownloadRevisedReport?: () => ClosureOpResult | Promise<ClosureOpResult>
  readonly onUploadNewImageRerun?: () => ClosureOpResult | Promise<ClosureOpResult>
}

export function StoreAppealVerdictDualCard({
  appealNumber,
  verdict,
  approved,
  rejected,
  initialMode = 'both',
  onOpenRefundLedger,
  onDownloadRevisedReport,
  onUploadNewImageRerun,
}: StoreAppealVerdictDualCardProps): ReactNode {
  const single = verdict ?? null
  const [mode, setMode] = useState<AppealVerdictViewMode>(single ? (single.outcome === 'appeal_approved' ? 'approved' : 'rejected') : initialMode)
  const [basisExpanded, setBasisExpanded] = useState(false)
  const op = useClosureRunner<'dl' | 'rr'>()
  const shownApproved = single ? (single.outcome === 'appeal_approved' ? single : undefined) : approved
  const shownRejected = single ? (single.outcome === 'appeal_rejected' ? single : undefined) : rejected
  const handleOpenLedger = () => { if (onOpenRefundLedger) onOpenRefundLedger(); else requestOpenUsageLedger() }

  return (
    <section
      className="sage-chat-card-l2 u3-closure-card voucher-card-s2"
      data-ds3-screen="ds3-a10c"
      data-appeal-verdict={single !== null ? single.outcome : mode}
      aria-label="申诉终局判定结果"
    >
      <div className="sage-chat-card-head">
        <div>
          <strong className="ds1-num"><StatusDot tone={single?.outcome === 'appeal_approved' ? 'success' : 'neutral'} /> {`申诉判定结果（申诉单 ${appealNumber}）`}</strong>
          {single === null ? (
            <div className="u3-ledger-sub">对照成立退费与维持原判两种结论。</div>
          ) : null}
        </div>
        {single === null ? (
          <div className="u3-verdict-tabs" role="tablist" aria-label="终局判定切换">
            {([
              ['both', '双态对照'],
              ['approved', '成立退费'],
              ['rejected', '维持原判'],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={mode === id}
                className="sg-choice-chip"
                onClick={() => setMode(id)}
              >
                {label}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="u3-verdict-grid" data-mode={single !== null ? (single.outcome === 'appeal_approved' ? 'approved' : 'rejected') : mode}>
        {mode !== 'rejected' && shownApproved !== undefined ? (
          <article className="u3-verdict-card" data-verdict-outcome="appeal_approved">
            <div className="u3-kv-row">
              <strong>终局判定 · 申诉成立并已退费</strong>
              <span className="u3-status-pill ds1-num" data-tone="success">{shownApproved.creditsLabel}</span>
            </div>
            <div className="u3-ledger-sub ds1-num">{`${shownApproved.referenceNo} · 判定时间 ${shownApproved.decidedAt}`}</div>
            <div className="u3-tone-strip" data-tone="success" role="status">{shownApproved.headline}</div>
            <div className="u3-kv-list">
              <div className="u3-kv-row"><span>复核对象</span><span>{shownApproved.targetSubject}</span></div>
              <div className="u3-kv-row"><span>{shownApproved.basisLabel}</span><span>{shownApproved.basisText}</span></div>
            </div>
            <div className="ds1-quote-actions">
              <Button variant="secondary" onClick={handleOpenLedger}>查看退款流水（A13b）</Button>
              {onDownloadRevisedReport && <Button variant="primary" onClick={() => { void op.run('dl', onDownloadRevisedReport) }}>下载修正后报告</Button>}
            </div>
          </article>
        ) : null}

        {mode !== 'approved' && shownRejected !== undefined ? (
          <article className="u3-verdict-card" data-verdict-outcome="appeal_rejected">
            <div className="u3-kv-row">
              <strong>终局判定 · 维持原判（不予退费）</strong>
              <span className="u3-status-pill ds1-num" data-tone="neutral">{shownRejected.creditsLabel}</span>
            </div>
            <div className="u3-ledger-sub ds1-num">{`${shownRejected.referenceNo} · ${shownRejected.reviewerLabel ?? '复核专员 + 律衡联合复核'}`}</div>
            <div className="u3-tone-strip" data-tone="warning" role="status">{shownRejected.headline}</div>
            <Kv rows={[[shownRejected.basisLabel, shownRejected.basisText], ...(shownRejected.suggestionText ? [['整改建议', shownRejected.suggestionText] as const] : [])]} />
            {basisExpanded && <p className="control-note" role="status">{`复核依据详情：${shownRejected.basisText}`}</p>}
            <div className="ds1-quote-actions">
              <Button variant="ghost" aria-expanded={basisExpanded} onClick={() => setBasisExpanded((v) => !v)}>{basisExpanded ? '收起复核依据' : '查看复核依据详情'}</Button>
              {onUploadNewImageRerun && <Button variant="secondary" onClick={() => { void op.run('rr', onUploadNewImageRerun) }}>上传正侧面新图重审</Button>}
            </div>
          </article>
        ) : null}
      </div>

      <Note note={op.note} />
    </section>
  )
}
