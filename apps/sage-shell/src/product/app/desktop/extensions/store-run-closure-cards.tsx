/** Wave U3 (ADR-0715): DS3-A07f (interrupted_retryable), DS3-A08f (partial_delivery) & DS3-A10c (dual verdict). */
import { useState, type ReactNode } from 'react'
import type { AppealVerdictDetailDTO } from '../client/commerce-closure-parsers.js'
import { Button } from '../ui/button.js'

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
  readonly onExportDiagnosticLog?: (runId: string) => void | Promise<void>
  readonly onCancelAndRelease?: (runId: string) => void | Promise<void>
  readonly onRetryFromCheckpoint?: (runId: string) => void | Promise<void>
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
  onExportDiagnosticLog,
  onCancelAndRelease,
  onRetryFromCheckpoint,
}: StoreInterruptedRetryCardProps): ReactNode {
  const [pendingOp, setPendingOp] = useState<'retry' | 'cancel' | 'export' | null>(null)
  const [statusNote, setStatusNote] = useState<string | null>(null)
  const locked = busy || pendingOp !== null

  const runOp = async (op: 'retry' | 'cancel' | 'export', fn: (() => void | Promise<void>) | undefined, doneMsg: string): Promise<void> => {
    if (locked) return
    setPendingOp(op)
    try {
      await fn?.()
      setStatusNote(doneMsg)
    } finally {
      setPendingOp(null)
    }
  }

  return (
    <section
      className="sage-chat-card-l2 u3-closure-card"
      data-ds3-screen="ds3-a07f"
      data-run-state="interrupted_retryable"
      aria-label="运行中断可免重传续跑"
    >
      <div className="u3-kv-row">
        <strong className="ds1-num">{`已完成缓存（${String(cachedUnits.length)} / ${String(totalUnits)} 张）`}</strong>
        <span className="u3-ledger-sub">中断前结果已本地保存</span>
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
          <strong>{`运行异常中断 · 第 ${String(interruptedUnitPosition)} 张超时`}</strong>
          <div className="ds1-num">{`连接超时 · ${interruptedTime}（详细诊断码已记入本地诊断包）`}</div>
        </div>
        <span className="u3-status-pill" data-tone="danger">运行中断</span>
      </div>

      <p className="control-note">
        {`审核第 ${String(interruptedUnitPosition)} 张（${interruptedFilename}）时云端模型响应超时。前 ${String(cachedUnits.length)} 张结果与 ${String(cachedInputCount)} 份原始图片素材均已安全保留在本地会话缓存中，支持断点续跑，无需重新上传图片或重新配置。`}
      </p>

      <div className="u3-tone-strip" data-tone="success" role="status">
        <div>
          <strong className="ds1-num">额度保护已生效：本次中断实扣 0 credits</strong>
          <div className="ds1-num">
            {`原预留 ${String(reservedCredits)} credits 暂存保护中；若取消任务将 100% 原路释放回「${accountName}」共享池`}
          </div>
        </div>
        <span className="u3-status-pill ds1-num" data-tone="success">实扣 0 credits</span>
      </div>

      <div className="u3-kv-list">
        <div className="u3-kv-row">
          <span>断点位置</span>
          <span className="ds1-num">{`第 ${String(interruptedUnitPosition)} / ${String(totalUnits)} 张（${interruptedFilename}）· 重试将跳过已缓存的前 ${String(cachedUnits.length)} 张`}</span>
        </div>
        <div className="u3-kv-row">
          <span>本地缓存文件</span>
          <span className="ds1-num">{`${String(cachedInputCount)} 张原图已锁定（无需重传）`}</span>
        </div>
      </div>

      <div className="u3-card-foot">
        <Button
          variant="ghost"
          busy={pendingOp === 'export'}
          busyLabel="提交中…"
          disabled={locked}
          onClick={() => {
            void runOp('export', () => onExportDiagnosticLog?.(runId), '已导出本地脱敏诊断日志（含超时明细）。')
          }}
        >
          导出诊断日志
        </Button>
        <div className="ds1-quote-actions">
          <Button
            variant="secondary"
            busy={pendingOp === 'cancel'}
            busyLabel="提交中…"
            disabled={locked}
            onClick={() => {
              void runOp(
                'cancel',
                () => onCancelAndRelease?.(runId),
                `已取消本次运行，预留 ${String(reservedCredits)} credits 已 100% 原路释放。`,
              )
            }}
          >
            取消并释放预留
          </Button>
          <Button
            variant="primary"
            busy={pendingOp === 'retry'}
            busyLabel="提交中…"
            disabled={locked}
            onClick={() => {
              void runOp(
                'retry',
                () => onRetryFromCheckpoint?.(runId),
                `已免重传续跑，正在从第 ${String(interruptedUnitPosition)} 张（${interruptedFilename}）恢复审核。`,
              )
            }}
          >
            {`免重传立即重试（从第 ${String(interruptedUnitPosition)} 张续跑）`}
          </Button>
        </div>
      </div>

      {statusNote !== null ? <p className="control-note" role="status">{statusNote}</p> : null}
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
  readonly units: readonly StorePartialDeliveryUnit[]
  readonly busy?: boolean
  readonly onAppeal?: (runId: string) => void
  readonly onReplaceAndRerun?: (filename: string) => void | Promise<void>
  readonly onDownloadQualifiedReport?: (runId: string) => void | Promise<void>
}

export function StorePartialDeliveryCard({
  runId,
  workflowTitle,
  appealDeadlineLabel,
  reservedCredits,
  chargedCredits,
  refundedCredits,
  units,
  busy = false,
  onAppeal,
  onReplaceAndRerun,
  onDownloadQualifiedReport,
}: StorePartialDeliveryCardProps): ReactNode {
  const [downloading, setDownloading] = useState(false)
  const [rerunning, setRerunning] = useState(false)
  const [statusNote, setStatusNote] = useState<string | null>(null)
  const qualifiedCount = units.filter((u) => u.qualified).length
  const unqualifiedUnits = units.filter((u) => !u.qualified)
  const firstUnqualified = unqualifiedUnits[0] ?? null
  const locked = busy || downloading || rerunning

  return (
    <section
      className="sage-chat-card-l2 u3-closure-card"
      data-ds3-screen="ds3-a08f"
      data-run-state="partial_delivery"
      aria-label="部分交付按合格计费"
    >
      <div className="sage-chat-card-head">
        <div>
          <strong className="ds1-num">{`已交付 ${String(qualifiedCount)} 张合格报告 · ${String(unqualifiedUnits.length)} 张未合格未计费`}</strong>
          <div className="u3-ledger-sub">{`${workflowTitle} · ${appealDeadlineLabel}`}</div>
        </div>
        <span className="u3-status-pill" data-tone="warning">部分交付</span>
      </div>

      <div className="u3-kpi-grid is-3" aria-label="按合格计费结算">
        <div className="u3-kpi-tile">
          <span>原预留额度</span>
          <strong className="ds1-num">{`${String(reservedCredits)} credits`}</strong>
        </div>
        <div className="u3-kpi-tile">
          <span className="ds1-num">{`按合格实扣（${String(qualifiedCount)} 张）`}</span>
          <strong className="ds1-num">{`${String(chargedCredits)} credits`}</strong>
        </div>
        <div className="u3-kpi-tile">
          <span className="ds1-num">{`未合格自动退回（${String(unqualifiedUnits.length)} 张）`}</span>
          <strong className="ds1-num">{`+${String(refundedCredits)} credits`}</strong>
        </div>
      </div>

      <ul className="u3-unit-list" aria-label="逐项交付与计费明细">
        {units.map((unit) => (
          <li key={unit.position} className="u3-unit-row" data-qualified={unit.qualified ? 'true' : 'false'}>
            <div>
              <span className="u3-status-pill" data-tone={unit.qualified ? 'success' : 'neutral'}>
                {unit.qualified ? '合格交付' : '未计费'}
              </span>
              {' '}
              <strong className="ds1-num">{`${String(unit.position)} · ${unit.filename}`}</strong>
              <div className="u3-ledger-sub">{unit.summary}</div>
            </div>
            <span className="ds1-num">
              {unit.qualified
                ? `实扣 ${String(unit.chargedCredits)} credits`
                : `未计费 · 已退回预留 ${String(unit.refundedCredits)} credits`}
            </span>
          </li>
        ))}
      </ul>

      <div className="u3-card-foot">
        <Button
          variant="ghost"
          disabled={locked}
          onClick={() => {
            onAppeal?.(runId)
            setStatusNote('已进入 72 小时申诉通道，可选择争议条目并提交依据。')
          }}
        >
          72 小时内申诉
        </Button>
        <div className="ds1-quote-actions">
          {firstUnqualified !== null ? (
            <Button
              variant="secondary"
              busy={rerunning}
              busyLabel="提交中…"
              disabled={locked}
              onClick={() => {
                setRerunning(true)
                void Promise.resolve(onReplaceAndRerun?.(firstUnqualified.filename)).finally(() => {
                  setRerunning(false)
                  setStatusNote(`已准备替换「${firstUnqualified.filename}」并单独重审（10 credits）。`)
                })
              }}
            >
              {`替换${firstUnqualified.filename.replace(/\.[^.]+$/u, '')}并重审（10 credits）`}
            </Button>
          ) : null}
          <Button
            variant="primary"
            busy={downloading}
            busyLabel="提交中…"
            disabled={locked}
            onClick={() => {
              setDownloading(true)
              void Promise.resolve(onDownloadQualifiedReport?.(runId)).finally(() => {
                setDownloading(false)
                setStatusNote(`已导出 ${String(qualifiedCount)} 份合格审核报告与汇总表。`)
              })
            }}
          >
            {`下载 ${String(qualifiedCount)} 份合格报告与汇总表`}
          </Button>
        </div>
      </div>

      {statusNote !== null ? <p className="control-note" role="status">{statusNote}</p> : null}
    </section>
  )
}

export type AppealVerdictViewMode = 'both' | 'approved' | 'rejected'

export interface StoreAppealVerdictDualCardProps {
  readonly appealNumber: string
  readonly approved: AppealVerdictDetailDTO
  readonly rejected: AppealVerdictDetailDTO
  readonly initialMode?: AppealVerdictViewMode
  readonly onOpenRefundLedger?: () => void
  readonly onDownloadRevisedReport?: () => void
  readonly onUploadNewImageRerun?: () => void
}

export function StoreAppealVerdictDualCard({
  appealNumber,
  approved,
  rejected,
  initialMode = 'both',
  onOpenRefundLedger,
  onDownloadRevisedReport,
  onUploadNewImageRerun,
}: StoreAppealVerdictDualCardProps): ReactNode {
  const [mode, setMode] = useState<AppealVerdictViewMode>(initialMode)
  const [basisExpanded, setBasisExpanded] = useState(false)
  const [statusNote, setStatusNote] = useState<string | null>(null)

  const handleOpenLedger = (): void => {
    if (onOpenRefundLedger !== undefined) {
      onOpenRefundLedger()
    } else if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sage:open-usage-ledger'))
    }
    setStatusNote('已跳转至「用量明细与退款记录（A13b）」。')
  }

  return (
    <section
      className="sage-chat-card-l2 u3-closure-card"
      data-ds3-screen="ds3-a10c"
      data-appeal-verdict={mode}
      aria-label="申诉终局判定结果"
    >
      <div className="sage-chat-card-head">
        <div>
          <strong className="ds1-num">{`申诉判定结果对照（申诉单 ${appealNumber}）`}</strong>
          <div className="u3-ledger-sub">展示「申诉成立并退费」与「维持原判并附详细理由」两种终局判定态</div>
        </div>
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
      </div>

      <div className="u3-verdict-grid" data-mode={mode}>
        {mode !== 'rejected' ? (
          <article className="u3-verdict-card" data-verdict-outcome="appeal_approved">
            <div className="u3-kv-row">
              <strong>终局判定 · 申诉成立并已退费</strong>
              <span className="u3-status-pill ds1-num" data-tone="success">{approved.creditsLabel}</span>
            </div>
            <div className="u3-ledger-sub ds1-num">{`${approved.referenceNo} · 判定时间 ${approved.decidedAt}`}</div>
            <div className="u3-tone-strip" data-tone="success" role="status">{approved.headline}</div>
            <div className="u3-kv-list">
              <div className="u3-kv-row"><span>复核对象</span><span>{approved.targetSubject}</span></div>
              <div className="u3-kv-row"><span>{approved.basisLabel}</span><span>{approved.basisText}</span></div>
            </div>
            <div className="ds1-quote-actions">
              <Button variant="secondary" onClick={handleOpenLedger}>查看退款流水（A13b）</Button>
              <Button
                variant="primary"
                onClick={() => {
                  onDownloadRevisedReport?.()
                  setStatusNote('已下载律衡同步修正后的审核报告。')
                }}
              >
                下载修正后报告
              </Button>
            </div>
          </article>
        ) : null}

        {mode !== 'approved' ? (
          <article className="u3-verdict-card" data-verdict-outcome="appeal_rejected">
            <div className="u3-kv-row">
              <strong>终局判定 · 维持原判（不予退费）</strong>
              <span className="u3-status-pill ds1-num" data-tone="neutral">{rejected.creditsLabel}</span>
            </div>
            <div className="u3-ledger-sub ds1-num">
              {`${rejected.referenceNo} · ${rejected.reviewerLabel ?? '复核专员 + 律衡联合复核'}`}
            </div>
            <div className="u3-tone-strip" data-tone="warning" role="status">{rejected.headline}</div>
            <div className="u3-kv-list">
              <div className="u3-kv-row"><span>{rejected.basisLabel}</span><span>{rejected.basisText}</span></div>
              {rejected.suggestionText ? (
                <div className="u3-kv-row"><span>整改建议</span><span>{rejected.suggestionText}</span></div>
              ) : null}
            </div>
            {basisExpanded ? (
              <p className="control-note" role="status">
                复核依据详情：本次联合复核已比对原始像素比例、透视误差与平台规则条款，结论符合平台审核口径。
              </p>
            ) : null}
            <div className="ds1-quote-actions">
              <Button variant="ghost" aria-expanded={basisExpanded} onClick={() => setBasisExpanded((v) => !v)}>
                {basisExpanded ? '收起复核依据' : '查看复核依据详情'}
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  onUploadNewImageRerun?.()
                  setStatusNote('已准备上传正侧面新图并单独重审（仅需 10 credits）。')
                }}
              >
                上传正侧面新图重审
              </Button>
            </div>
          </article>
        ) : null}
      </div>

      {statusNote !== null ? <p className="control-note" role="status">{statusNote}</p> : null}
    </section>
  )
}
