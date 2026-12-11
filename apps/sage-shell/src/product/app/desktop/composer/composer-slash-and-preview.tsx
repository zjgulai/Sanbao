/**
 * F02a (Figma 2520:43..591 & Composer v3):
 * 1. Dual-grouped slash command palette (`会话命令` vs `快捷模板`) preserving contiguous option indices.
 * 2. Pre-send context & recall preview bar so the user sees what will accompany the next message
 *    before hitting Send.
 */
import type { ReactNode } from 'react'

export interface SlashMenuItem {
  readonly command: string
  readonly syntax: string
  readonly summary: string
  readonly session?: true
}

export function ComposerSlashMenu({
  items,
  activeIndex,
  onPick,
}: {
  readonly items: readonly SlashMenuItem[]
  readonly activeIndex: number
  readonly onPick: (item: SlashMenuItem) => void
}): ReactNode {
  if (items.length === 0) return null
  const sessionItems = items.filter((i) => i.session === true)
  const templateItems = items.filter((i) => i.session !== true)
  let runningIdx = 0

  const renderRow = (item: SlashMenuItem) => {
    const idx = runningIdx
    runningIdx += 1
    const args = item.syntax.slice(item.command.length).trim()
    return (
      <button
        key={item.command}
        id={`slash-opt-${item.command.slice(1)}`}
        type="button"
        role="option"
        aria-selected={idx === activeIndex}
        className="composer-slash-option"
        aria-label={`选用斜杠指令 ${item.command}`}
        title={item.summary}
        onClick={() => onPick(item)}>
        <span className="composer-slash-head">
          <strong>{item.command}</strong>
          {args === '' ? null : <small>{args}</small>}
        </span>
        <span className="composer-slash-summary">{item.summary}</span>
      </button>
    )
  }

  return (
    <>
      {sessionItems.length > 0 ? (
        <div role="group" aria-label="会话命令">
          <small className="page-note composer-slash-group-label">会话命令（发送后直接执行）</small>
          {sessionItems.map(renderRow)}
        </div>
      ) : null}
      {templateItems.length > 0 ? (
        <div role="group" aria-label="快捷模板">
          <small className="page-note composer-slash-group-label">快捷模板（展开到输入框草稿）</small>
          {templateItems.map(renderRow)}
        </div>
      ) : null}
    </>
  )
}

export function ComposerPreSendPreviewBar({
  expertAlias,
  skillNames,
  attachmentCount,
  mode,
  knowledgeSummary,
  strictBlocked = false,
}: {
  readonly expertAlias?: string | null | undefined
  readonly skillNames: readonly string[]
  readonly attachmentCount: number
  readonly mode: string | null
  readonly hasDraft: boolean
  readonly knowledgeSummary?: string | undefined
  readonly strictBlocked?: boolean | undefined
}): ReactNode {
  const parts: string[] = []
  if (expertAlias != null && expertAlias !== '') parts.push(`主责专家「${expertAlias}」`)
  if (skillNames.length > 0) parts.push(`技能 ${skillNames.join('、')}`)
  if (attachmentCount > 0) parts.push(`附件 ${String(attachmentCount)} 份`)
  if (mode !== null) parts.push(`模式 ${mode}`)
  if (knowledgeSummary !== undefined) parts.push(`知识范围：${knowledgeSummary}`)
  if (parts.length === 0) return null
  return (
    <div className="composer-presend-preview" role="status" aria-label="发送前上下文预览">
      <small className="page-note">{`即将随消息携带：${parts.join(' · ')}${strictBlocked ? ' · 严格范围能力缺失，发送已阻断' : ''}`}</small>
    </div>
  )
}
