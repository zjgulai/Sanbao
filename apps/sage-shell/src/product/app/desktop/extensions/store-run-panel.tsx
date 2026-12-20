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
  StoreAppealDialog,
  StoreAppealTimelineCard,
  StoreCancelSettlementCard,
  StoreContentReviewAuditCard,
} from './store-run-lifecycle-cards.js'
import {
  StoreRunQuoteSteps,
  type StoreRunPanelProps,
  type StoreRunnableWorkflowOption,
} from './store-run-quote-steps.js'

export type { StoreRunPanelProps, StoreRunnableWorkflowOption }

/** A07b / A08 / A09 / A10b: run progress, cancel, accept, deliverables, and appeal timeline. */
function RunResult(props: StoreRunPanelProps & { readonly run: StoreRunView }): ReactNode {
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
  } = props

  const [appealDialogOpen, setAppealDialogOpen] = useState(false)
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
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              onAppeal(run.runId)
              if (onSubmitAppeal !== undefined) setAppealDialogOpen(true)
            }}
          >
            去申诉
          </button>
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

      {hasAppeal ? <StoreAppealTimelineCard run={run} /> : null}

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
                      <button
                        type="button"
                        className={unlocked ? 'text-button' : 'ds1-solid-disabled plugin-uninstall-locked'}
                        style={unlocked ? undefined : { opacity: 1 }}
                        disabled={busy || !unlocked}
                        title={unlocked ? undefined : DRAFT_LOCKED_TOOLTIP}
                        aria-label={`复制草稿 ${draft.title}`}
                        onClick={() => { onCopyDraft?.(draft.draftId) }}
                      >
                        复制
                      </button>
                      <button
                        type="button"
                        className={unlocked ? 'text-button' : 'ds1-solid-disabled plugin-uninstall-locked'}
                        style={unlocked ? undefined : { opacity: 1 }}
                        disabled={busy || !unlocked}
                        title={unlocked ? undefined : DRAFT_LOCKED_TOOLTIP}
                        aria-label={`导出文件 ${draft.title}`}
                        onClick={() => { onExportDraft?.(draft.draftId, draft.title) }}
                      >
                        导出文件
                      </button>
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

export function StoreRunPanel(props: StoreRunPanelProps): ReactNode {
  return props.run === null
    ? <StoreRunQuoteSteps {...props} />
    : <RunResult {...props} run={props.run} />
}
