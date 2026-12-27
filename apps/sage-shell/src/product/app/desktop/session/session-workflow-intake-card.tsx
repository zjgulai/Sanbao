import { useState, type ReactNode } from 'react'
import type { DesktopAttachmentStatus } from '../composer/attachments.js'
import { Icon } from '../ui/icons.js'

/**
 * Stitch 2.7 (`app_a06b` / `app_98_s5_1024`): in-session structured workflow intake card.
 * Lists ONLY real picked/stored attachments from `attachments` (zero mock filenames)
 * and renders honest estimation guidance without fabricating 0 credits.
 */
export const WORKFLOW_INTAKE_CATEGORIES = ['母婴用品', '小家电', '美妆个护', '户外运动', '家居百货'] as const

const STAGE_LABEL: Readonly<Record<string, string>> = {
  stored: '已就绪',
  uploading: '上传中',
  candidate: '待上传',
  failed: '未通过',
  'source-changed': '源文件已变更',
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} B`
  if (bytes < 1_048_576) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1_048_576).toFixed(1)} MB`
}

export function SessionWorkflowIntakeCard({
  workflowTitle,
  attachments,
  estimateLabel = null,
  busy = false,
  onPickAttachments,
  onSubmitIntake,
  onDismiss,
}: {
  readonly workflowTitle: string
  readonly attachments?: DesktopAttachmentStatus
  readonly estimateLabel?: string | null
  readonly busy?: boolean
  readonly onPickAttachments?: () => void
  readonly onSubmitIntake: (payload: {
    readonly category: string
    readonly note: string
    readonly fileNames: readonly string[]
  }) => void
  readonly onDismiss?: () => void
}): ReactNode {
  const [category, setCategory] = useState<string>(WORKFLOW_INTAKE_CATEGORIES[0])
  const [note, setNote] = useState('')
  const [showProgress, setShowProgress] = useState(false)
  const items = attachments?.state === 'read'
    ? attachments.items.filter((item) => item.stage !== 'cancelled' && item.stage !== 'sent')
    : []
  const fileNames = items.map((item) => item.name)
  const canSubmit = !busy && (items.length > 0 || note.trim() !== '')

  return (
    <section className="sage-chat-card-l2 sage-workflow-intake" data-node-kind="workflow-intake" aria-label={`补充资料：${workflowTitle}`}>
      <header className="sage-chat-card-head">
        <strong><Icon name="file" size={14} /> {`补充资料 · ${workflowTitle}`}</strong>
        <div className="sage-plan-actions">
          <button
            type="button"
            className="text-button intake-topbar-toggle"
            aria-expanded={showProgress}
            onClick={() => setShowProgress((prev) => !prev)}>
            运行进度
          </button>
          <span className="sage-tone-badge" data-tone="brand">{`已选 ${String(items.length)} 份资料`}</span>
        </div>
      </header>
      {showProgress ? (
        <p className="control-note" role="status">当前阶段：1 补充资料 → 2 确认方案 → 3 执行交付 → 4 验收归档</p>
      ) : null}
      <div className="sage-workflow-intake-block intake-slot-s3">
        <span className="sage-workflow-intake-label">商品品类</span>
        <div className="sage-workflow-intake-pills" role="group" aria-label="商品品类">
          {WORKFLOW_INTAKE_CATEGORIES.map((entry) => (
            <button
              key={entry}
              type="button"
              className={category === entry ? 'sg-choice-chip is-selected' : 'sg-choice-chip'}
              aria-pressed={category === entry}
              onClick={() => setCategory(entry)}>
              {entry}
            </button>
          ))}
        </div>
      </div>
      <div className="sage-workflow-intake-block intake-dropzone-s3">
        <div className="sage-workflow-intake-rowhead">
          <span className="sage-workflow-intake-label">待处理图片或文件</span>
          {onPickAttachments !== undefined
            ? <button type="button" className="text-button" disabled={busy} onClick={onPickAttachments}>+ 添加图片</button>
            : null}
        </div>
        {items.length === 0
          ? <p className="control-note">尚未选择待处理图片，请点击「+ 添加图片」或下方输入补充要求。</p>
          : <ul className="workspace-list" aria-label="已选资料清单">
            {items.map((item) => (
              <li key={item.itemId} className="matter-row" data-attachment-stage={item.stage}>
                <span>{item.name}</span>
                <small className="page-note">{`${formatBytes(item.bytes)} · ${STAGE_LABEL[item.stage] ?? '待确认'}`}</small>
              </li>
            ))}
          </ul>}
      </div>
      <div className="sage-workflow-intake-block intake-slot-s3">
        <label className="sage-workflow-intake-label" htmlFor="sage-wf-intake-note">补充说明（选填）</label>
        <input
          id="sage-wf-intake-note"
          type="text"
          className="sg-field"
          aria-label="补充说明（选填）"
          placeholder="重点检查目标市场合规条款与标签完整度…"
          value={note}
          onChange={(event) => setNote(event.currentTarget.value)}
        />
      </div>
      <footer className="sage-workflow-intake-footer">
        <span className="page-note">{estimateLabel ?? '提交后按已选资料与规则库生成估算'}</span>
        <div className="control-actions">
          {onDismiss !== undefined
            ? <button type="button" className="text-button" disabled={busy} onClick={onDismiss}>收起</button>
            : null}
          <button
            type="button"
            className="primary-button"
            disabled={!canSubmit}
            onClick={() => onSubmitIntake({ category, note: note.trim(), fileNames })}>
            提交资料并生成报价
          </button>
        </div>
      </footer>
    </section>
  )
}
