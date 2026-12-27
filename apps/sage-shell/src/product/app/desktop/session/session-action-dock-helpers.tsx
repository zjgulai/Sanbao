import type { ReactNode } from 'react'
import type { DesktopApprovalCard } from './session.js'

/**
 * Stitch 2.7 (`app_a07c_actiondock`): queue switcher tabs, Seatbelt shell command preview,
 * and structured write diff preview extracted out of session-action-dock.tsx (< 800 lines).
 */
const SHELL_TOOL_RE = /(?:^|[._/])(?:bash|sh|shell|exec|terminal|command|run_command)$/iu

export function isShellApprovalTool(toolName: string): boolean {
  return SHELL_TOOL_RE.test(toolName.trim())
}

function friendlyApprovalTabLabel(toolName: string): string {
  if (isShellApprovalTool(toolName)) return '高危命令执行'
  const stripped = toolName.replace(/^mcp__[^_]+__/iu, '').replace(/^mcp__/iu, '')
  const cleaned = stripped.replace(/[_-]+/gu, ' ').trim()
  return cleaned.length > 18 ? `${cleaned.slice(0, 18)}…` : cleaned || '操作审批'
}

export interface ApprovalDiffPreviewLine {
  readonly kind: 'del' | 'add' | 'ctx'
  readonly text: string
}

export function extractApprovalDiffLines(reason: string | null | undefined): readonly ApprovalDiffPreviewLine[] {
  if (typeof reason !== 'string' || reason.trim() === '') return []
  const lines: ApprovalDiffPreviewLine[] = []
  for (const rawLine of reason.split('\n')) {
    const trimmed = rawLine.trim()
    if (trimmed === '') continue
    if (/^[-－]\s+/u.test(trimmed)) {
      lines.push({ kind: 'del', text: trimmed })
    } else if (/^[+＋]\s+/u.test(trimmed)) {
      lines.push({ kind: 'add', text: trimmed })
    } else if (trimmed.includes('→') || trimmed.includes('->')) {
      lines.push({ kind: 'ctx', text: trimmed })
    }
    if (lines.length >= 6) break
  }
  return lines
}

export function ApprovalQueueTabs({
  cards,
  activeIndex,
  onSelectIndex,
}: {
  readonly cards: readonly DesktopApprovalCard[]
  readonly activeIndex: number
  readonly onSelectIndex: (index: number) => void
}): ReactNode {
  if (cards.length <= 1) return null
  return (
    <div className="sage-approval-queue-tabs" data-approval-queue-tabs="true" role="tablist" aria-label="待审批队列切换">
      {cards.map((item, idx) => (
        <button
          key={item.requestId}
          type="button"
          role="tab"
          aria-selected={idx === activeIndex}
          className={idx === activeIndex ? 'sg-choice-chip is-selected' : 'sg-choice-chip'}
          onClick={() => onSelectIndex(idx)}>
          {`第 ${String(idx + 1)} 项 · ${friendlyApprovalTabLabel(item.toolName)}`}
        </button>
      ))}
    </div>
  )
}

export function CommandApprovalPreview({
  toolName,
  reason,
  workspaceRoot,
}: {
  readonly toolName: string
  readonly reason: string | null | undefined
  readonly workspaceRoot?: string | undefined
}): ReactNode {
  if (!isShellApprovalTool(toolName)) return null
  const cmdText = typeof reason === 'string' && reason.trim() !== ''
    ? reason.trim()
    : toolName
  return (
    <div className="sage-command-preview" data-command-preview="true">
      <div className="sage-command-preview-head">
        <span className="sage-tone-badge" data-tone="brand">受本机安全沙箱保护</span>
        {workspaceRoot !== undefined && workspaceRoot !== ''
          ? <small className="page-note">{`工作目录：${workspaceRoot}`}</small>
          : null}
      </div>
      <pre className="sage-command-code"><code>{`$ ${cmdText}`}</code></pre>
    </div>
  )
}

export function HighRiskSignOffConfirm({
  checked,
  disabled,
  onChange,
}: {
  readonly checked: boolean
  readonly disabled: boolean
  readonly onChange: (checked: boolean) => void
}): ReactNode {
  return (
    <label className="action-dock-risk-confirm" data-high-risk-confirm="true">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-label="我已核对影响范围并确认执行高风险操作"
        onChange={(event) => onChange(event.currentTarget.checked)}
      />
      <span>我已核对影响范围与变更内容，确认批准并执行该高风险操作</span>
    </label>
  )
}

export function WriteApprovalDiffPreview({
  lines,
}: {
  readonly lines: readonly ApprovalDiffPreviewLine[]
}): ReactNode {
  if (lines.length === 0) return null
  return (
    <details className="sage-approval-diff-preview" data-approval-diff-preview="true">
      <summary>{`查看差异预览（${String(lines.length)} 条变更）`}</summary>
      <ul className="sage-approval-diff-list">
        {lines.map((line, idx) => (
          <li key={`${line.kind}-${String(idx)}`} data-diff-kind={line.kind}>
            <code>{line.text}</code>
          </li>
        ))}
      </ul>
    </details>
  )
}
