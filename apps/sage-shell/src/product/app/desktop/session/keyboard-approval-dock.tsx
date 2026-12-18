/**
 * Full-Keyboard Zero-Mouse Inline Approval & Capability Lease Dock (`SAGE-W3-02`, `ADR-0668`).
 *
 * Supports `Space` to toggle `dry_run` financial impact diff preview, `⌘+Enter` for single approval,
 * `⌘+Shift+Enter` for `30m` 4-tuple capability lease (physically hidden & disabled when
 * `destructiveHint` or `turnTainted` is true), and `⌘+Backspace` to annotate & submit rejection.
 */
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'

import { isEditableKeyTarget, isImeComposing } from '../ui/keyboard-guards.js'

export interface DryRunFinancialDiffItem {
  readonly label: string
  readonly beforeText: string
  readonly afterText: string
  readonly deltaText: string
  readonly severity?: 'normal' | 'warn' | 'danger'
}

export interface ApprovalLeaseScopeLabels {
  readonly matterLabel: string
  readonly productLabel: string
  readonly actionLabel: string
  readonly workspaceLabel: string
}

export interface KeyboardApprovalDockProps {
  readonly title: string
  readonly summaryText: string
  readonly scopeLabels?: ApprovalLeaseScopeLabels
  readonly destructiveHint?: boolean
  readonly turnTainted?: boolean
  readonly dryRunDiffs?: readonly DryRunFinancialDiffItem[]
  readonly defaultDiffExpanded?: boolean
  readonly disabled?: boolean
  readonly onApproveOnce: () => void
  readonly onApproveWith30mLease?: () => void
  readonly onReject: (reason: string) => void
}

export function KeyboardApprovalDock({
  title,
  summaryText,
  scopeLabels,
  destructiveHint = false,
  turnTainted = false,
  dryRunDiffs = [],
  defaultDiffExpanded = false,
  disabled = false,
  onApproveOnce,
  onApproveWith30mLease,
  onReject,
}: KeyboardApprovalDockProps): ReactNode {
  const [diffExpanded, setDiffExpanded] = useState(defaultDiffExpanded)
  const [rejectMode, setRejectMode] = useState(false)
  const [rejectReason, setRejectReason] = useState('')
  const rejectInputRef = useRef<HTMLInputElement | null>(null)

  const leaseForbidden = destructiveHint || turnTainted
  const canIssueLease = !leaseForbidden && onApproveWith30mLease !== undefined

  useEffect(() => {
    if (rejectMode) rejectInputRef.current?.focus()
  }, [rejectMode])

  const submitRejection = (): void => {
    if (disabled) return
    const trimmed = rejectReason.trim()
    onReject(trimmed === '' ? '人工退回调整参数' : trimmed)
  }

  const handleDockKeyDown = (event: ReactKeyboardEvent<HTMLElement>): void => {
    if (disabled || isImeComposing(event)) return
    const mod = event.metaKey || event.ctrlKey

    if (mod && event.key === 'Enter') {
      if (event.shiftKey) {
        if (!canIssueLease) return
        event.preventDefault()
        onApproveWith30mLease()
        return
      }
      event.preventDefault()
      onApproveOnce()
      return
    }

    if (mod && event.key === 'Backspace') {
      event.preventDefault()
      if (!rejectMode) {
        setRejectMode(true)
      } else {
        submitRejection()
      }
      return
    }

    if ((event.key === ' ' || event.code === 'Space') && !mod && !event.altKey && !isEditableKeyTarget(event.target)) {
      if (event.target instanceof HTMLElement && event.target.tagName === 'BUTTON') return
      if (dryRunDiffs.length > 0) {
        event.preventDefault()
        setDiffExpanded((prev) => !prev)
      }
    }
  }

  return (
    <section
      className="sage-keyboard-approval-dock"
      role="region"
      aria-label="操作确认台"
      tabIndex={0}
      onKeyDown={handleDockKeyDown}
      data-lease-eligible={String(canIssueLease)}
      data-destructive-hint={String(destructiveHint)}
      data-turn-tainted={String(turnTainted)}
    >
      <header className="sage-kbd-dock-head">
        <strong className="sage-kbd-dock-title">{title}</strong>
        <div className="sage-kbd-dock-pills">
          {destructiveHint ? (
            <span className="sage-kbd-dock-pill" data-pill="destructive-lock">高风险变更 · 仅限单次确认</span>
          ) : null}
          {turnTainted ? (
            <span className="sage-kbd-dock-pill" data-pill="taint-lock">含外部不可信内容 · 已挂起免审期</span>
          ) : null}
        </div>
      </header>

      <p className="sage-kbd-dock-summary">{summaryText}</p>

      {scopeLabels !== undefined ? (
        <div className="sage-kbd-dock-scope" aria-label="确认作用范围">
          <span>事项：{scopeLabels.matterLabel}</span>
          <span>·</span>
          <span>商品：{scopeLabels.productLabel}</span>
          <span>·</span>
          <span>动作：{scopeLabels.actionLabel}</span>
          <span>·</span>
          <span>目录：{scopeLabels.workspaceLabel}</span>
        </div>
      ) : null}

      {dryRunDiffs.length > 0 ? (
        <div className="sage-kbd-dock-diffs">
          <button
            type="button"
            className="sage-kbd-dock-btn"
            data-tone="secondary"
            aria-expanded={diffExpanded}
            aria-label={diffExpanded ? '收起经营影响预演' : '展开经营影响预演'}
            disabled={disabled}
            title={disabled ? '当前操作台已锁定' : undefined}
            onClick={() => setDiffExpanded((prev) => !prev)}
          >
            {diffExpanded ? '收起经营影响预演 (空格)' : `展开经营影响预演 · ${String(dryRunDiffs.length)} 项指标 (空格)`}
          </button>

          {diffExpanded ? (
            <ul className="sage-kbd-dock-diff-list" aria-label="经营影响预演对比">
              {dryRunDiffs.map((item) => (
                <li key={item.label} className="sage-kbd-dock-diff-row" data-severity={item.severity ?? 'normal'}>
                  <span className="sage-kbd-dock-diff-label">{item.label}</span>
                  <span className="sage-kbd-dock-diff-val">
                    {item.beforeText} → <strong>{item.afterText}</strong> ({item.deltaText})
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {rejectMode ? (
        <div className="sage-kbd-dock-reject-row">
          <input
            ref={rejectInputRef}
            type="text"
            className="sage-kbd-dock-reject-input"
            value={rejectReason}
            disabled={disabled}
            aria-label="驳回批注说明"
            placeholder="填写驳回原因或参数调整要求"
            onChange={(e) => setRejectReason(e.target.value)}
            onKeyDown={(e) => {
              if (isImeComposing(e)) return
              if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
                e.preventDefault()
                e.stopPropagation()
                submitRejection()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                setRejectMode(false)
              }
            }}
          />
          <button
            type="button"
            className="sage-kbd-dock-btn"
            data-tone="danger"
            aria-label="确认提交驳回"
            disabled={disabled}
            title={disabled ? '当前操作台已锁定' : undefined}
            onClick={submitRejection}
          >
            确认驳回 (⌘⌫)
          </button>
          <button
            type="button"
            className="sage-kbd-dock-btn"
            data-tone="secondary"
            aria-label="取消驳回输入"
            disabled={disabled}
            title={disabled ? '当前操作台已锁定' : undefined}
            onClick={() => setRejectMode(false)}
          >
            取消
          </button>
        </div>
      ) : null}

      <div className="sage-kbd-dock-actions">
        <button
          type="button"
          className="sage-kbd-dock-btn"
          data-tone="primary"
          data-action="approve-once"
          aria-label="单次允许本次操作"
          disabled={disabled}
          title={disabled ? '当前操作台已锁定' : undefined}
          onClick={onApproveOnce}
        >
          单次允许 (⌘Enter)
        </button>

        {canIssueLease ? (
          <button
            type="button"
            className="sage-kbd-dock-btn"
            data-tone="secondary"
            data-action="approve-lease-30m"
            aria-label="允许本次并在 30 分钟内对同事项同商品同类操作免审"
            disabled={disabled}
            title={disabled ? '当前操作台已锁定' : undefined}
            onClick={onApproveWith30mLease}
          >
            30 分钟内同类免审 (⌘⇧Enter)
          </button>
        ) : null}

        <button
          type="button"
          className="sage-kbd-dock-btn"
          data-tone="danger"
          data-action="reject-annotate"
          aria-label="驳回操作并填写修改意见"
          disabled={disabled}
          title={disabled ? '当前操作台已锁定' : undefined}
          onClick={() => (rejectMode ? submitRejection() : setRejectMode(true))}
        >
          驳回并批注 (⌘⌫)
        </button>
      </div>
    </section>
  )
}
