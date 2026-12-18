/**
 * Wave R3 (Stitch 2.7 `app_16c`): 工作区独立「撤销写回堆栈（Undo Writeback）」。
 *
 * Strictly consumes real `DesktopEditDraftSlot`, `readDesktopEditDraftDiff`, and
 * `undoDesktopEditDraftWriteback` without fabricated snapshots. Keeps ARIA labels distinct
 * from `EditDraftsSection` (`撤销写回 ...` vs `一键回滚 ...`) so both can coexist safely.
 */
import { useState, type ReactNode } from 'react'

import {
  readDesktopEditDraftDiff,
  undoDesktopEditDraftWriteback,
  type DesktopEditDraft,
  type DesktopEditDraftDiff,
  type DesktopEditDraftSlot,
} from '../composer/edit-drafts.js'
import { explainRefusal } from '../ui/reason-copy.js'

type WritebackSnapshotDraft = DesktopEditDraft & {
  readonly writeback:
    | { readonly state: 'written'; readonly receiptRef: string }
    | { readonly state: 'undone'; readonly receiptRef: string }
}

function isWritebackSnapshot(draft: DesktopEditDraft): draft is WritebackSnapshotDraft {
  return draft.writeback.state === 'written' || draft.writeback.state === 'undone'
}

export function UndoWritebackStack({
  slot,
  defaultOpen = false,
  onChanged,
}: {
  readonly slot?: DesktopEditDraftSlot
  readonly defaultOpen?: boolean | undefined
  readonly onChanged?: () => void
}): ReactNode {
  const [open, setOpen] = useState(defaultOpen)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [openDiff, setOpenDiff] = useState<{
    readonly draftId: string
    readonly diff: DesktopEditDraftDiff
  } | null>(null)

  const snapshots: readonly WritebackSnapshotDraft[] = slot?.state === 'read'
    ? [...slot.drafts.filter(isWritebackSnapshot)].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    : []
  const rollbackableCount = snapshots.filter((draft) => draft.writeback.state === 'written').length

  const statusBadgeText = slot === undefined
    ? '未读取'
    : slot.state !== 'read'
      ? '未关联事项'
      : rollbackableCount > 0
        ? `${String(rollbackableCount)} 条可回滚`
        : snapshots.length > 0
          ? `已全部回滚（${String(snapshots.length)}）`
          : '暂无写回快照'

  const toggleDiff = async (draft: WritebackSnapshotDraft): Promise<void> => {
    if (busyId !== null) return
    if (openDiff !== null && openDiff.draftId === draft.draftId) {
      setOpenDiff(null)
      return
    }
    setBusyId(`diff:${draft.draftId}`)
    setNote('')
    try {
      const outcome = await readDesktopEditDraftDiff(draft.draftId)
      if (outcome.kind === 'read') {
        setOpenDiff({ draftId: draft.draftId, diff: outcome.diff })
        if (outcome.diff.sourceChanged) {
          setNote(`「${draft.name}」的磁盘原文件在回写后又有新变化；下方对比基于草稿基线版本计算。`)
        }
      } else if (outcome.kind === 'unknown') {
        setNote('读取写回差异超时了，请重试。')
      } else {
        setNote(explainRefusal('读取写回差异没成功', outcome.code, '暂时无法展示差异。'))
      }
    } finally {
      setBusyId(null)
    }
  }

  const runRollback = async (draft: WritebackSnapshotDraft): Promise<void> => {
    if (busyId !== null || draft.writeback.state !== 'written') return
    setBusyId(`undo:${draft.draftId}`)
    setNote('')
    try {
      const outcome = await undoDesktopEditDraftWriteback(draft.draftId)
      if (outcome.kind === 'undone') {
        setOpenDiff((prev) => (prev?.draftId === draft.draftId ? null : prev))
        setNote(`已回滚「${draft.name}」至写前备份（记录 ${outcome.receiptRef}）。`)
        onChanged?.()
      } else if (outcome.kind === 'not-ready') {
        setNote(explainRefusal('暂时无法回滚', outcome.code, '原文件保持当前状态。'))
      } else if (outcome.kind === 'unknown') {
        setNote('回滚超时了，请先刷新核对磁盘文件状态。')
      } else if (outcome.kind === 'refused') {
        setNote(explainRefusal('一键回滚没成功', outcome.code, '原文件没有改动。'))
      } else {
        setNote('请刷新核对磁盘文件状态。')
      }
    } finally {
      setBusyId(null)
    }
  }

  return (
    <section className="ws-undo-stack" aria-label="撤销写回堆栈">
      <div className="ws-undo-bar">
        <div className="ws-undo-bar-main">
          <strong>撤销写回堆栈</strong>
          <span
            className="ws-undo-badge"
            {...(rollbackableCount > 0 ? { 'data-tone': 'warning' } : {})}
          >
            {statusBadgeText}
          </span>
        </div>
        <button
          type="button"
          className="text-button"
          aria-expanded={open}
          aria-label="切换撤销写回堆栈"
          onClick={() => setOpen((current) => !current)}
        >
          {open ? '收起堆栈' : '查看写回堆栈'}
        </button>
      </div>

      {open ? (
        <div className="ws-undo-panel" role="region" aria-label="撤销写回堆栈详情">
          {slot === undefined ? (
            <p className="workspace-note" role="status">写回堆栈尚未读取。这不代表没有写回记录。</p>
          ) : slot.state !== 'read' ? (
            <p className="workspace-note" role="status">先选中一个进行中的事项，再查看对应的写回快照堆栈。</p>
          ) : snapshots.length === 0 ? (
            <p className="workspace-note" role="status">当前事项还没有已落盘的写回快照。完成一次确认回写后，可在这里预览差异或一键回滚。</p>
          ) : (
            <ul className="ws-undo-list" aria-label="写回快照列表">
              {snapshots.map((draft) => {
                const isWritten = draft.writeback.state === 'written'
                const showingDiff = openDiff !== null && openDiff.draftId === draft.draftId
                return (
                  <li key={draft.draftId} className="ws-undo-row" data-writeback-state={draft.writeback.state}>
                    <div className="ws-undo-row-main">
                      <div>
                        <strong>{draft.name}</strong>
                        <span className="ws-undo-state-pill" data-state={draft.writeback.state}>
                          {isWritten ? '可回滚' : '已恢复写前备份'}
                        </span>
                      </div>
                      <small className="page-note ws-undo-meta">
                        {`${draft.path} · 变更摘要 ${String(draft.sourceCharacters)}→${String(draft.proposedCharacters)} 字 · 版本 ${draft.basedVersion.slice(0, 12)} · 回执 ${draft.writeback.receiptRef} · ${draft.updatedAt}`}
                      </small>
                    </div>
                    <div className="ws-undo-row-actions">
                      <button
                        type="button"
                        className="text-button"
                        aria-label={`预览写回差异 ${draft.name}`}
                        disabled={busyId !== null}
                        onClick={() => { void toggleDiff(draft) }}
                      >
                        {busyId === `diff:${draft.draftId}` ? '读取差异中…' : showingDiff ? '收起差异' : '预览差异'}
                      </button>
                      {isWritten ? (
                        <button
                          type="button"
                          className="text-button"
                          aria-label={`一键回滚 ${draft.name}`}
                          disabled={busyId !== null}
                          onClick={() => { void runRollback(draft) }}
                        >
                          {busyId === `undo:${draft.draftId}` ? '回滚中…' : '一键回滚至上一快照'}
                        </button>
                      ) : null}
                    </div>
                    {showingDiff ? (
                      <div className="ws-undo-diff" role="region" aria-label={`写回差异预览 ${draft.name}`}>
                        <p className="workspace-note">
                          {`依据版本 ${openDiff.diff.basedVersion.slice(0, 12)} → ${openDiff.diff.currentVersion === null ? '当前文件读不到' : openDiff.diff.currentVersion.slice(0, 12)} · +${String(openDiff.diff.addedLines)} / −${String(openDiff.diff.removedLines)}`}
                          {openDiff.diff.sourceChanged ? ' · 源已变更' : ''}
                        </p>
                        <pre className="edit-draft-diff-body">
                          {openDiff.diff.lines
                            .map((line) => `${line.kind === 'add' ? '+' : line.kind === 'remove' ? '-' : ' '} ${line.text}`)
                            .join('\n')}
                          {openDiff.diff.truncated ? '\n…（已截断）' : ''}
                        </pre>
                      </div>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          )}
          {note !== '' ? <p className="workspace-note" role="status">{note}</p> : null}
        </div>
      ) : null}
    </section>
  )
}
