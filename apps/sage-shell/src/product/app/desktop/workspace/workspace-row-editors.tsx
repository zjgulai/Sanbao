/**
 * Inline editors for one workspace row: the F-009 remove confirmation (ADR-0453 D1) and the rename
 * field. Extracted from workspace-and-matter-pages.tsx to keep that file under the 800-line budget
 * (paper-tiger Wave 144); the page still owns every piece of state and every request.
 */
import type { ReactNode } from 'react'

export interface WorkspaceRowEntry { readonly workspaceId: string; readonly title: string }

export function WorkspaceRemoveConfirm({ entry, busy, onConfirm, onCancel }: {
  readonly entry: WorkspaceRowEntry; readonly busy: boolean; readonly onConfirm: () => void; readonly onCancel: () => void
}): ReactNode {
  return <div className="workspace-rename" role="group" aria-label="确认移除工作区">
    <span className="control-note">{`移除「${entry.title}」的登记？目录与其中的文件保留在磁盘上。`}</span>
    <button type="button" className="text-button danger-button" aria-label={`确认移除工作区 ${entry.title}`} disabled={busy} onClick={onConfirm}>确认移除</button>
    <button type="button" className="text-button" aria-label="取消移除工作区" disabled={busy} onClick={onCancel}>取消</button>
  </div>
}

export function WorkspaceRenameEditor({ value, busy, onChange, onSave, onCancel }: {
  readonly value: string; readonly busy: boolean; readonly onChange: (next: string) => void; readonly onSave: () => void; readonly onCancel: () => void
}): ReactNode {
  return <div className="workspace-rename" aria-label="工作区重命名">
    <input type="text" aria-label="工作区新名称" value={value} disabled={busy} onChange={(event) => onChange(event.target.value)} />
    <button type="button" className="text-button" aria-label="保存工作区名称" disabled={busy || value.trim() === ''} onClick={onSave}>保存</button>
    <button type="button" className="text-button" aria-label="取消工作区重命名" disabled={busy} onClick={onCancel}>取消</button>
  </div>
}
