/**
 * T-W2-06 / UI-11 (EVO-R047 / EVO-R061 / EVO-R063, Stitch A16b): one shared step-receipt view
 * for connector and knowledge-base objects.
 *
 * A receipt is evidence the Host actually returned, never something the renderer invents. Partial
 * success keeps the effective objects and offers a retry only for the failed step; an
 * `unknown_timeout` may only be reconciled (核对结果) and never blindly rebuilt. When the Host does
 * not return steps, the panel says so instead of faking a single-step success.
 */
import type { ReactNode } from 'react'

import type { OperationStepReceipt } from '../../../../domain/evo-contracts.js'
import { explainRefusal } from '../ui/reason-copy.js'
import {
  OPERATION_STEP_LABELS,
  OPERATION_STEP_STATE_LABELS,
  summarizeOperationReceipts,
} from './operation-receipts.js'

export function OperationReceiptPanel({ receipts, onRetryStep, onReconcile }: {
  readonly receipts: readonly OperationStepReceipt[] | null | undefined
  readonly onRetryStep?: (receipt: OperationStepReceipt) => void
  readonly onReconcile?: (receipt: OperationStepReceipt) => void
}): ReactNode {
  if (receipts === undefined) return null
  if (receipts === null) {
    return <p className="page-note" data-operation-receipt="not-provided">
      本机尚未提供分步回执；本次只按单步结果处理，部分成功时不会假装全部完成。
    </p>
  }
  if (receipts.length === 0) {
    return <p className="page-note" data-operation-receipt="empty">没有可展示的操作步骤。</p>
  }
  const summary = summarizeOperationReceipts(receipts)
  if (!summary.consistent) {
    return <p className="page-note" role="status" data-operation-receipt="inconsistent" data-reason="operation-receipt-id-mismatch">
      回执的操作编号不一致，不能合并展示；请重新读取对象状态后再核对。
    </p>
  }
  return <section className="sg-card-flush" aria-label="操作回执" data-operation-id={summary.operationId ?? undefined} data-operation-receipt="steps">
    <div className="sg-card-header">
      <div className="sg-card-header-text">
        <span className="sg-card-header-title">操作回执</span>
        <span className="sg-card-header-subtitle">
          {summary.partial
            ? `部分成功：已生效 ${String(summary.succeeded.length)} 步；只对失败步提供单步重试。`
            : summary.failed.length > 0
              ? '本次操作未完成；已生效的对象会保留。'
              : summary.unknown.length > 0
                ? '有步骤结果未知；先核对结果，不会盲目重建。'
                : '全部步骤已生效。'}
        </span>
      </div>
      <details className="sage-tech-detail-flat" data-tech-detail="true">
        <summary>操作编号</summary>
        <code>{summary.operationId ?? '未记录'}</code>
      </details>
    </div>
    <ul className="sg-list" aria-label="操作步骤回执">
      {receipts.map((receipt, index) => <li key={`${receipt.stepKey}:${String(index)}`} className="matter-row"
        data-operation-step={receipt.stepKey} data-operation-state={receipt.state}>
        <span className="sg-count-badge sg-count-badge-brand">{OPERATION_STEP_LABELS[receipt.stepKey]}</span>
        <div>
          <strong data-step-state={receipt.state}>{OPERATION_STEP_STATE_LABELS[receipt.state]}</strong>
          {receipt.retainedObjectSummary === undefined ? null : <p>已保留：{receipt.retainedObjectSummary}</p>}
          {receipt.reasonCode === undefined ? null : <p data-reason={receipt.reasonCode}>{explainRefusal('这一步没有生效', receipt.reasonCode)}</p>}
        </div>
        {receipt.state === 'failed' && receipt.retryableSingleStep && onRetryStep !== undefined
          ? <button type="button" className="text-button" aria-label={`单步重试 ${OPERATION_STEP_LABELS[receipt.stepKey]}`}
            onClick={() => onRetryStep(receipt)}>单步重试</button>
          : null}
        {receipt.state === 'failed' && receipt.retryableSingleStep && onRetryStep === undefined
          ? <span className="page-note">单步重试需要本机支持</span>
          : null}
        {receipt.state === 'unknown_timeout' && onReconcile !== undefined
          ? <button type="button" className="text-button" aria-label={`核对结果 ${OPERATION_STEP_LABELS[receipt.stepKey]}`}
            onClick={() => onReconcile(receipt)}>核对结果</button>
          : null}
        {receipt.state === 'unknown_timeout' && onReconcile === undefined
          ? <span className="page-note">需要重新读取后核对</span>
          : null}
      </li>)}
    </ul>
  </section>
}

/** The six lifecycle actions users confuse with each other. This is a definition list, not an
 *  action surface: each row names what the action changes and what it never touches. */
export function LifecycleBoundaryLegend(): ReactNode {
  return <details className="sage-tech-detail-flat" data-tech-detail="true">
    <summary>关闭、移除与解绑的区别</summary>
    <dl className="market-card-facts" aria-label="操作边界说明">
      <div><dt>关闭面板</dt><dd>只收起界面，不改变连接、授权或知识库。</dd></div>
      <div><dt>停止后续步骤</dt><dd>保留已生效对象，未执行步骤不再执行。</dd></div>
      <div><dt>暂停访问</dt><dd>保留连接与凭据，暂停运行时访问；恢复后继续使用原授权。</dd></div>
      <div><dt>移除连接</dt><dd>删除本机连接与凭据；远端授权按吊销结果显示，失败时保留「结果待核对」。</dd></div>
      <div><dt>解绑专家</dt><dd>只解除专家与知识库关联，不删除知识库，也不撤销账号授权。</dd></div>
      <div><dt>删除本地登记</dt><dd>只删除本机登记，不影响远端资料或服务商侧数据。</dd></div>
    </dl>
  </details>
}
