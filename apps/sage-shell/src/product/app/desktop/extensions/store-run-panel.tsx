/**
 * T-W4-02 & Wave F3 (TKT-F3-03): Generalized Store quote, run cancel/accept,
 * 1000-char appeal form (`A09`), and appeal ticket timeline (`A10b`) surface.
 *
 * The panel is presentation only. The internal execution ledger has no button,
 * route or label on this surface.
 */
import { useEffect, useState, type ReactNode } from 'react'
import {
  DELIVERABLE_LABELS,
  DRAFT_LOCKED_TOOLTIP,
  appealOpen,
  chargeText,
  copyUnlocked,
  isContentReviewWorkflow,
  sampleNotice,
  type StoreRunView,
} from './store-run-contract.js'
import {
  formatAppealFileSize,
  parseAppealVerdict,
} from '../client/commerce-closure-parsers.js'
import {
  AppealSupplementModal,
  StoreAppealDialog,
  StoreAppealTimelineCard,
  StoreAppealVerdictDualCard,
  StoreCancelSettlementCard,
  StoreContentReviewAuditCard,
  StoreInterruptedRetryCard,
  StorePartialDeliveryCard,
} from './store-run-lifecycle-cards.js'
import {
  exportLocalDiagnosticsBundle,
  retryStoreRun,
  submitAppealSupplement,
  uploadAppealSupplementFiles,
} from './store-run-client.js'
import type { StoreQuoteView } from './store-run-contract.js'
import { requestOpenUsageLedger } from '../settings/usage-ledger-refunds-page.js'
import { explainRefusal } from '../ui/reason-copy.js'
import {
  StoreRunQuoteSteps,
  type StoreRunPanelProps,
  type StoreRunnableWorkflowOption,
} from './store-run-quote-steps.js'

export type { StoreRunPanelProps, StoreRunnableWorkflowOption }

export interface StoreRunPanelClosureProps {
  readonly onRetryQuote?: (quote: StoreQuoteView) => void
  readonly onRefreshRun?: (runId: string) => void | Promise<void>
  readonly onResetToQuote?: () => void
}

function downloadUrl(url: string, filename: string): void {
  if (typeof document === 'undefined') return
  const a = document.createElement('a')
  a.href = url; a.download = filename; a.click()
}
function downloadQualified(run: StoreRunView, onXlsx?: (id: string) => void) {
  if (run.summaryCsv?.zh) { downloadUrl(run.summaryCsv.zh, `audit-summary-${run.runId}.csv`); return { ok: true, message: '已开始下载云端汇总表。' } }
  const signed = run.deliverables.filter((d) => d.url)
  if (signed.length) { signed.forEach((d) => downloadUrl(d.url!, d.filename)); return { ok: true, message: `已开始下载 ${signed.length} 份报告。` } }
  if (onXlsx) { onXlsx(run.runId); return { ok: true } }
  return { ok: false, message: '暂无可用下载链接。' }
}

/** A07b / A08 / A09 / A10b / A10c: run progress, cancel, accept, deliverables, and appeal timeline. */
function RunResult(props: StoreRunPanelProps & StoreRunPanelClosureProps & { readonly run: StoreRunView }): ReactNode {
  const {
    run,
    busy,
    message,
    workflowTitle,
    onCancelRun,
    onAcceptRun,
    onWidenTo90Days,
    onAppeal,
    onSubmitAppeal,
    drafts = [],
    handoffs = [],
    lockedDraftIds,
    onRefreshDrafts,
    onHandoff,
    onCopyDraft,
    onExportDraft,
    onReplaceSafeDraft,
    onOpenDeliverables,
    onMaterializeDeliverables,
    onExportAuditXlsx,
    occurrenceReplacements,
    onApplyOccurrenceReplacement,
    onConfirmOccurrenceReplacement,
    onRetryQuote,
    onRefreshRun,
    onResetToQuote,
  } = props

  const [appealDialogOpen, setAppealDialogOpen] = useState(false)
  const [supplementModalOpen, setSupplementModalOpen] = useState(false)
  useEffect(() => {
    if (run.appeal !== undefined && run.appeal !== null) setAppealDialogOpen(false)
    if (run.appealStatus !== undefined && run.appealStatus !== null) setAppealDialogOpen(false)
    if (run.acceptedAt !== undefined && run.acceptedAt !== null) setAppealDialogOpen(false)
    if (run.canAppeal === false) setAppealDialogOpen(false)
  }, [run.acceptedAt, run.appeal, run.appealStatus, run.canAppeal])

  const notice = sampleNotice(run)
  const open = appealOpen(run, new Date())
  const isAccepted = run.acceptedAt !== undefined && run.acceptedAt !== null
  const hasAppeal = (run.appeal !== undefined && run.appeal !== null)
    || (run.appealStatus !== undefined && run.appealStatus !== null)
  const canAcceptNow = run.state === 'delivered'
    && !isAccepted
    && !hasAppeal
    && (run.canAccept ?? open)
  const canCancelNow = (run.state === 'queued' || run.state === 'running')
    && (run.canCancel ?? run.cancelRequested !== true)
  const insufficient = run.state === 'failed' && run.failureCode === 'SAMPLE_INSUFFICIENT'
  const headingTitle = `${run.workflowNameZh ?? workflowTitle ?? '用户情绪分析'}结果`
  const stateLabel = isAccepted
    ? '已验收'
    : run.state === 'delivered'
      ? '已交付'
      : run.state === 'failed'
        ? '未交付'
        : run.state === 'cancelled'
          ? '已取消'
          : '进行中'

  const unitRows = run.unitRows ?? []
  const unitPrice = run.unitPrice ?? 0
  const isPartialDelivery = run.state === 'delivered' && unitRows.length > 0 && (run.partialDelivery === true || unitRows.some((u) => !u.billable && !u.free))
  const reservedCredits = run.maxCredits ?? ((run.reserved ?? 0) > 0 ? run.reserved! : run.charged + (run.refunded ?? 0))
  const refundedCredits = run.refunded ?? run.releasedCredits ?? Math.max(0, reservedCredits - run.charged)
  const decidedVerdict = run.appeal?.state === 'decided' ? parseAppealVerdict(run.appeal) : null
  const downloadRun = () => downloadQualified(run, onExportAuditXlsx)
  const openAppeal = (id: string) => { onAppeal(id); if (onSubmitAppeal) setAppealDialogOpen(true) }

  return (
    <section
      className="sage-store-result"
      data-testid="store-sentiment-result"
      data-state={run.state}
      data-acceptance-state={isAccepted ? 'accepted' : 'pending'}
    >
      <header className="sage-store-result__head">
        <h2>{headingTitle}</h2>
        <p className="ds1-num">
          运行 {run.runId} · {stateLabel}
          {' · '}
          {chargeText(run)}
        </p>
      </header>

      {(run.state === 'queued' || run.state === 'running') ? (
        <div className="ds1-quote-meta" role="status" data-testid="store-run-progress">
          {run.progress !== undefined && run.progress !== null ? (
            <p className="ds1-num">{`处理进度：${String(run.progress.done)} / ${String(run.progress.total)}`}</p>
          ) : (
            <p>{run.cancelRequested === true ? '正在取消运行并结算已完成部分…' : '工作流正在执行中…'}</p>
          )}
          {run.unitRows !== undefined && run.unitRows.length > 0 ? (
            <ul className="workspace-list" aria-label="逐图审核进度">
              {run.unitRows.map((unit) => (
                <li key={unit.unitId} className="ds1-num">
                  {`#${String(unit.position)} · ${unit.filename} · ${unit.state}`}
                </li>
              ))}
            </ul>
          ) : null}
          {canCancelNow && onCancelRun !== undefined ? (
            <div className="page-tools">
              <button
                type="button"
                className="sg-button"
                data-testid="store-cancel-run-btn"
                disabled={busy}
                onClick={() => onCancelRun(run.runId)}
              >
                取消运行
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {run.state === 'cancelled' ? <StoreCancelSettlementCard run={run} /> : null}

      {run.state === 'failed' && !insufficient && run.interruptedUnitIndex != null && (
        <StoreInterruptedRetryCard
          runId={run.runId}
          interruptedTime={run.interruptedAt ?? '刚刚'}
          interruptedUnitPosition={run.interruptedUnitIndex}
          totalUnits={run.units ?? run.progress?.total ?? unitRows.length}
          interruptedFilename={run.interruptedFilename ?? '待审素材'}
          reservedCredits={reservedCredits}
          accountName="当前计费账户"
          cachedUnits={unitRows.filter((u) => u.state === 'reviewed' || u.state === 'no_content').map((u) => ({ position: u.position, filename: u.filename, statusLabel: u.state === 'no_content' ? '无可审内容' : '已审核' }))}
          cachedInputCount={run.cachedInputCount ?? run.units ?? unitRows.length}
          busy={busy}
          allowCancel={false}
          onExportDiagnosticLog={async (id) => {
            const res = await exportLocalDiagnosticsBundle()
            if (res.state !== 'read') return { ok: false, message: explainRefusal('导出诊断日志未完成', res.code) }
            if (typeof Blob !== 'undefined' && typeof URL.createObjectURL === 'function') {
              const href = URL.createObjectURL(new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' }))
              downloadUrl(href, `sage-diagnostics-${id}.json`)
              URL.revokeObjectURL?.(href)
            }
            return { ok: true, message: '已导出本地脱敏诊断日志。' }
          }}
          onRetryFromCheckpoint={async (id) => {
            const res = await retryStoreRun(id)
            if (res.state !== 'read') return { ok: false, message: explainRefusal('免重传重试报价未完成', res.code) }
            onRetryQuote?.(res.data)
            return { ok: true, message: '已生成免重传重试报价。' }
          }}
        />
      )}

      {isPartialDelivery && (
        <StorePartialDeliveryCard
          runId={run.runId}
          workflowTitle={run.workflowNameZh ?? workflowTitle ?? '工业级内容审核'}
          appealDeadlineLabel={run.appealDeadline ? `交付后 72 小时内（${run.appealDeadline} 前）可申诉` : '交付后 72 小时内可申诉'}
          reservedCredits={reservedCredits}
          chargedCredits={run.charged}
          refundedCredits={refundedCredits}
          {...(run.unitPrice !== undefined ? { unitPriceCredits: run.unitPrice } : {})}
          units={unitRows.map((u) => ({
            position: u.position, filename: u.filename,
            summary: u.reason || (u.free ? '免费试用' : u.billable ? '合格交付' : '未合格未计费'),
            qualified: u.billable,
            chargedCredits: u.billable && !u.free ? unitPrice : 0,
            refundedCredits: !u.billable && !u.free ? unitPrice : 0,
          }))}
          busy={busy}
          onAppeal={openAppeal}
          onDownloadQualifiedReport={downloadRun}
        />
      )}

      {notice === null ? null : (
        <div className="sage-store-result__sample" data-tone={notice.tone} role="status">
          <strong>{notice.title}</strong>
          <p>{notice.detail}</p>
        </div>
      )}

      {insufficient ? (
        <button type="button" disabled={busy} onClick={onWidenTo90Days}>
          一键放宽近 90 天重试
        </button>
      ) : null}

      {(run.state === 'delivered' || (run.state === 'cancelled' && run.deliverables.length > 0)) && run.deliverables.length > 0 ? (
        <ul className="sage-store-result__deliverables" aria-label="交付文件">
          {run.deliverables.map((item) => {
            const wsFile = run.workspaceFiles?.find((f) => f.kind === item.kind || f.filename === item.filename)
            return (
              <li key={item.kind} data-kind={item.kind}>
                <span>{DELIVERABLE_LABELS[item.kind]}</span>
                <span className="sage-store-result__filename">{item.filename}</span>
                {wsFile !== undefined ? (
                  <small className="ds1-num" data-workspace-path={wsFile.relativePath}>
                    {`已落入工作区：${wsFile.relativePath}`}
                  </small>
                ) : null}
                {item.url === null
                  ? (wsFile === undefined ? <span>下载链接待核对</span> : null)
                  : <a href={item.url} download={item.filename}>打开</a>}
              </li>
            )
          })}
        </ul>
      ) : null}

      {run.state === 'delivered' && run.workspaceFiles !== undefined && run.workspaceFiles.length > 0 ? (
        <p className="control-note ds1-num" data-testid="store-workspace-landed-files">
          {`已同步至绑定工作区（${String(run.workspaceFiles.length)} 份）：${run.workspaceFiles.map((f) => f.relativePath).join('、')}`}
        </p>
      ) : null}

      {(isContentReviewWorkflow(run.workflow ?? '') || (run.unitRows !== undefined && run.unitRows.length > 0))
        && (run.state === 'delivered' || run.state === 'cancelled') ? (
        <StoreContentReviewAuditCard
          run={run}
          busy={busy}
          {...(occurrenceReplacements !== undefined ? { replacements: occurrenceReplacements } : {})}
          {...(onExportAuditXlsx !== undefined ? { onExportAuditXlsx } : {})}
          {...(onApplyOccurrenceReplacement !== undefined ? { onApplyReplacement: onApplyOccurrenceReplacement } : {})}
          {...(onConfirmOccurrenceReplacement !== undefined ? { onConfirmReplacement: onConfirmOccurrenceReplacement } : {})}
        />
      ) : null}

      {run.state === 'delivered' && (onOpenDeliverables !== undefined || onMaterializeDeliverables !== undefined || canAcceptNow || isAccepted) ? (
        <div className="page-tools">
          {isAccepted ? (
            <span className="wf-status-pill" data-status="live" data-testid="store-run-accepted-badge">
              {`已验收${run.acceptedAt ? ` · ${run.acceptedAt}` : ''}`}
            </span>
          ) : canAcceptNow && onAcceptRun !== undefined ? (
            <button
              type="button"
              className="primary-button"
              data-testid="store-accept-run-btn"
              disabled={busy}
              onClick={() => onAcceptRun(run.runId)}
            >
              确认验收
            </button>
          ) : null}
          {onMaterializeDeliverables !== undefined ? (
            <button
              type="button"
              className="text-button"
              data-testid="store-sync-workspace-btn"
              disabled={busy}
              onClick={() => onMaterializeDeliverables(run.runId)}
            >
              同步至工作区
            </button>
          ) : null}
          {onOpenDeliverables !== undefined ? (
            <button type="button" className="text-button" aria-label="在成果中打开" onClick={onOpenDeliverables}>
              在「成果」中打开
            </button>
          ) : null}
        </div>
      ) : null}

      {run.state === 'delivered' && open ? (
        <div className="sage-store-result__appeal" data-testid="store-appeal-entry">
          <p className="ds1-num">
            {run.appealDeadline !== null
              ? `交付后 72 小时内在结果页申诉（截止 ${run.appealDeadline}），2 个工作日内答复。`
              : '交付后 3 天内在结果页申诉，2 个工作日内答复。'}
          </p>
          <button type="button" disabled={busy} onClick={() => openAppeal(run.runId)}>去申诉</button>
        </div>
      ) : null}

      {appealDialogOpen && open && onSubmitAppeal !== undefined ? (
        <StoreAppealDialog
          runId={run.runId}
          busy={busy}
          onSubmit={(targetRunId, payload) => {
            onSubmitAppeal(targetRunId, payload)
          }}
          onCancel={() => setAppealDialogOpen(false)}
        />
      ) : null}

      {hasAppeal ? (
        <StoreAppealTimelineCard
          run={run}
          onOpenSupplement={() => setSupplementModalOpen(true)}
          onOpenRefundLedger={() => requestOpenUsageLedger()}
        />
      ) : null}

      {decidedVerdict && run.appeal && (
        <StoreAppealVerdictDualCard
          appealNumber={run.appeal.number}
          verdict={decidedVerdict}
          onOpenRefundLedger={requestOpenUsageLedger}
          onDownloadRevisedReport={downloadRun}
          {...(onResetToQuote ? { onUploadNewImageRerun: onResetToQuote } : {})}
        />
      )}

      {supplementModalOpen && hasAppeal && (
        <AppealSupplementModal
          appealNumber={run.appeal?.number ?? 'AP-PENDING'}
          deadlineLabel={run.appeal?.supplementDeadlineLabel ?? '运营复核中'}
          originalClaim={run.appeal?.reason || '已提交申诉主张'}
          busy={busy}
          onAttachFile={async (file) => {
            const up = await uploadAppealSupplementFiles([file])
            if (up.state !== 'read') throw new Error(explainRefusal('上传补充图片未完成', up.code))
            const f = up.data.files[0]
            return f ? { fileId: f.id, filename: f.filename, sizeLabel: formatAppealFileSize(f.size), note: '已上传', ready: true } : null
          }}
          onSubmit={async ({ appealNumber, note, attachments }) => {
            const res = await submitAppealSupplement({ runId: run.runId, appealNumber, note, fileIds: attachments.map((a) => a.fileId) })
            if (res.state !== 'read') return { ok: false, error: explainRefusal('补充材料提交未完成', res.code) }
            setSupplementModalOpen(false)
            await onRefreshRun?.(run.runId)
            return { ok: true }
          }}
          onCancel={() => setSupplementModalOpen(false)}
        />
      )}

      {message === null ? null : <p className="sage-store-quote__message" role="status">{message}</p>}

      {handoffs.length === 0 ? null : (
        <div className="sage-store-result__handoffs">
          <div className="ds1-quote-row">
            <p>5 条后续动作 · 交给对应专家开新会话（本期只出草稿，不发店铺）</p>
            <button
              type="button"
              className="text-button"
              data-testid="store-refresh-drafts-btn"
              disabled={busy}
              onClick={() => { onRefreshDrafts?.(run.runId) }}
            >
              刷新复核状态
            </button>
          </div>
          <ul>
            {handoffs.map((handoff) => {
              const draft = drafts.find((item) => item.insightKey === handoff.key)
              const unlocked = draft !== undefined && copyUnlocked(draft) && !(lockedDraftIds?.has(draft.draftId) ?? false)
              return (
                <li key={handoff.key} className="sage-store-handoff" data-key={handoff.key}>
                  <span>{handoff.label}</span>
                  <button type="button" disabled={busy} onClick={() => { onHandoff?.(handoff.key, handoff.expertId) }}>
                    交给 {handoff.expertName}
                  </button>
                  {draft === undefined ? <span className="sage-store-handoff__state">{handoff.gated ? '尚未生成草稿' : '专家接力 · 免复核'}</span> : (
                    <>
                      <span className="sage-store-handoff__state" data-state={draft.state}>
                        {draft.title} · {draft.state === 'reviewed_ready' && unlocked ? '已通过律衡复核' : draft.state === 'lvh_reviewing' ? '律衡复核中' : '待律衡复核'}
                      </span>
                      {([
                        ['复制', '复制草稿', () => onCopyDraft?.(draft.draftId)],
                        ['导出文件', '导出文件', () => onExportDraft?.(draft.draftId, draft.title)],
                      ] as const).map(([lbl, aria, fn]) => (
                        <button key={lbl} type="button" className={unlocked ? 'text-button' : 'ds1-solid-disabled plugin-uninstall-locked'} style={unlocked ? undefined : { opacity: 1 }} disabled={busy || !unlocked} title={unlocked ? undefined : DRAFT_LOCKED_TOOLTIP} aria-label={`${aria} ${draft.title}`} onClick={fn}>{lbl}</button>
                      ))}
                      {!unlocked && onReplaceSafeDraft !== undefined
                        ? <button type="button" className="text-button" disabled={busy}
                          onClick={() => { onReplaceSafeDraft(draft.draftId) }}>一键替换为安全表达</button>
                        : null}
                    </>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </section>
  )
}

export function StoreRunPanel(props: StoreRunPanelProps & StoreRunPanelClosureProps): ReactNode {
  return props.run === null
    ? <StoreRunQuoteSteps {...props} />
    : <RunResult {...props} run={props.run} />
}
