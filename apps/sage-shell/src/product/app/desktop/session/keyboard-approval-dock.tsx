/**
 * Full-Keyboard Zero-Mouse Inline Approval & Capability Lease Dock (`SAGE-W3-02`, `ADR-0668`).
 *
 * Supports `Space` to toggle `dry_run` financial impact diff preview, `⌘+Enter` for single approval,
 * `⌘+Shift+Enter` for `30m` 4-tuple capability lease (physically hidden & disabled when
 * `destructiveHint` or `turnTainted` is true), and `⌘+Backspace` to annotate & submit rejection.
 */
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'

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

const TABULAR_NUMS_STYLE: CSSProperties = { fontVariantNumeric: 'tabular-nums' }
const BASE_BTN: CSSProperties = { borderRadius: '10px', padding: '6px 12px', fontSize: 'var(--sage-fs-body-sm)' }

function solidButtonStyle(disabled: boolean, tone: 'primary' | 'secondary' | 'danger'): CSSProperties {
  if (disabled) {
    return { ...BASE_BTN, background: 'var(--sage-raised)', color: 'var(--sage-faint)', border: '1px solid var(--sage-border)', cursor: 'not-allowed' }
  }
  if (tone === 'primary') {
    return { ...BASE_BTN, background: 'var(--sage-action)', color: 'var(--sage-action-text)', border: '1px solid var(--sage-action)', cursor: 'pointer' }
  }
  if (tone === 'danger') {
    return { ...BASE_BTN, background: 'var(--sage-danger-soft)', color: 'var(--sage-danger)', border: '1px solid var(--sage-border)', cursor: 'pointer' }
  }
  return { ...BASE_BTN, background: 'var(--sage-surface)', color: 'var(--sage-ink)', border: '1px solid var(--sage-border)', cursor: 'pointer' }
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
      style={{
        background: 'var(--sage-surface)',
        border: '1px solid var(--sage-border)',
        borderRadius: '14px',
        padding: '14px 16px',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
      }}
    >
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <strong style={{ fontSize: 'var(--sage-fs-body)', color: 'var(--sage-ink)' }}>{title}</strong>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {destructiveHint ? (
            <span data-pill="destructive-lock" style={{ background: 'var(--sage-warning-soft)', color: 'var(--sage-warning)', borderRadius: '999px', padding: '4px 10px', fontSize: 'var(--sage-fs-sm)' }}>
              高风险变更 · 仅限单次确认
            </span>
          ) : null}
          {turnTainted ? (
            <span data-pill="taint-lock" style={{ background: 'var(--sage-danger-soft)', color: 'var(--sage-danger)', borderRadius: '999px', padding: '4px 10px', fontSize: 'var(--sage-fs-sm)' }}>
              含外部不可信内容 · 已挂起免审期
            </span>
          ) : null}
        </div>
      </header>

      <p style={{ margin: 0, fontSize: 'var(--sage-fs-body-sm)', color: 'var(--sage-muted)' }}>{summaryText}</p>

      {scopeLabels !== undefined ? (
        <div
          aria-label="确认作用范围"
          style={{
            display: 'flex',
            gap: '8px',
            flexWrap: 'wrap',
            fontSize: 'var(--sage-fs-sm)',
            color: 'var(--sage-muted)',
          }}
        >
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
        <div style={{ background: 'var(--sage-raised)', borderRadius: '10px', padding: '10px 12px' }}>
          <button
            type="button"
            aria-expanded={diffExpanded}
            aria-label={diffExpanded ? '收起经营影响预演' : '展开经营影响预演'}
            disabled={disabled}
            onClick={() => setDiffExpanded((prev) => !prev)}
            style={solidButtonStyle(disabled, 'secondary')}
          >
            {diffExpanded ? '收起经营影响预演 (空格)' : `展开经营影响预演 · ${String(dryRunDiffs.length)} 项指标 (空格)`}
          </button>

          {diffExpanded ? (
            <ul
              aria-label="经营影响预演对比"
              style={{ listStyle: 'none', margin: '10px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: '6px' }}
            >
              {dryRunDiffs.map((item) => (
                <li
                  key={item.label}
                  data-severity={item.severity ?? 'normal'}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '12px',
                    fontSize: 'var(--sage-fs-body-sm)',
                    ...TABULAR_NUMS_STYLE,
                  }}
                >
                  <span style={{ color: 'var(--sage-ink)' }}>{item.label}</span>
                  <span style={{ color: 'var(--sage-muted)', ...TABULAR_NUMS_STYLE }}>
                    {item.beforeText} → <strong style={{ color: 'var(--sage-ink)' }}>{item.afterText}</strong> ({item.deltaText})
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {rejectMode ? (
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            ref={rejectInputRef}
            type="text"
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
            style={{
              flex: '1 1 200px',
              padding: '6px 10px',
              borderRadius: '6px',
              border: '1px solid var(--sage-field-border)',
              fontSize: 'var(--sage-fs-body-sm)',
              background: disabled ? 'var(--sage-raised)' : 'var(--sage-surface)',
              color: disabled ? 'var(--sage-faint)' : 'var(--sage-ink)',
            }}
          />
          <button
            type="button"
            aria-label="确认提交驳回"
            disabled={disabled}
            onClick={submitRejection}
            style={solidButtonStyle(disabled, 'danger')}
          >
            确认驳回 (⌘⌫)
          </button>
          <button
            type="button"
            aria-label="取消驳回输入"
            disabled={disabled}
            onClick={() => setRejectMode(false)}
            style={solidButtonStyle(disabled, 'secondary')}
          >
            取消
          </button>
        </div>
      ) : null}

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
        <button
          type="button"
          data-action="approve-once"
          aria-label="单次允许本次操作"
          disabled={disabled}
          onClick={onApproveOnce}
          style={solidButtonStyle(disabled, 'primary')}
        >
          单次允许 (⌘Enter)
        </button>

        {canIssueLease ? (
          <button
            type="button"
            data-action="approve-lease-30m"
            aria-label="允许本次并在 30 分钟内对同事项同商品同类操作免审"
            disabled={disabled}
            onClick={onApproveWith30mLease}
            style={{ ...solidButtonStyle(disabled, 'secondary'), ...TABULAR_NUMS_STYLE }}
          >
            30 分钟内同类免审 (⌘⇧Enter)
          </button>
        ) : null}

        <button
          type="button"
          data-action="reject-annotate"
          aria-label="驳回操作并填写修改意见"
          disabled={disabled}
          onClick={() => (rejectMode ? submitRejection() : setRejectMode(true))}
          style={solidButtonStyle(disabled, 'danger')}
        >
          驳回并批注 (⌘⌫)
        </button>
      </div>
    </section>
  )
}
