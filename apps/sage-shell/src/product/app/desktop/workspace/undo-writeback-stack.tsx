/**
 * Wave R3 (Stitch 2.7 `app_16c`): 工作区独立「撤销写回堆栈（Undo Writeback）」。
 *
 * Strictly consumes real `DesktopEditDraftSlot`, `readDesktopEditDraftDiff`, and
 * `undoDesktopEditDraftWriteback` without fabricated snapshots. Keeps ARIA labels distinct
 * from `EditDraftsSection` (`撤销写回 ...` vs `一键回滚 ...`) so both can coexist safely.
 */
import { useState, type ReactNode } from 'react'

import type {
  ExcelDiffSnapshotDiffOutcome,
  ExcelWritebackSnapshotDiffView,
} from '../../../../appservice/contracts.js'
import {
  readDesktopEditDraftDiff,
  undoDesktopEditDraftWriteback,
  type DesktopEditDraft,
  type DesktopEditDraftDiff,
  type DesktopEditDraftSlot,
} from '../composer/edit-drafts.js'
import type { ExcelRollbackActionResult } from '../composer/excel-diff.js'
import { excelDiffRefusalText } from '../composer/excel-diff-copy.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { ExpertPortrait } from '../ui/expert-avatar.js'

function resolveSnapshotExpert(path: string): { readonly id: string; readonly alias: string } {
  if (/\.xlsx$|\.csv$|finance|pricing|budget|定价|毛利|预算/iu.test(path)) return { id: 'AGT-016', alias: '知量' }
  if (/compliance|audit|epr|law|合规|法务|审核/iu.test(path)) return { id: 'AGT-043', alias: '律衡' }
  return { id: 'AGT-030', alias: '叙事' }
}

function scrubShaPrefix(text: string): string {
  return text.replace(/sha256:/giu, '')
}

type WritebackSnapshotDraft = DesktopEditDraft & {
  readonly writeback:
    | { readonly state: 'written'; readonly receiptRef: string }
    | { readonly state: 'undone'; readonly receiptRef: string }
}

function isWritebackSnapshot(draft: DesktopEditDraft): draft is WritebackSnapshotDraft {
  return draft.writeback.state === 'written' || draft.writeback.state === 'undone'
}

function shortDigest(digest: string): string {
  return digest.replace(/^sha256:/u, '').slice(0, 12)
}

export interface ExcelWritebackSnapshotView {
  readonly snapshotId?: string
  readonly reviewId: string
  readonly matterRef?: string
  readonly path: string
  readonly createdAt?: string
  readonly writtenAt: string
  readonly beforeSha256?: string
  readonly afterSha256?: string
  readonly originalSha256: string
  readonly draftSha256: string
  readonly currentDiskSha256?: string | null
  readonly changedCellsCount?: number
  readonly diskConflict?: boolean
  readonly undoState: 'available' | 'restored'
  readonly restoredAt?: string | null
  readonly diffLines: readonly string[]
}

interface PendingExcelConflict {
  readonly snapshotId: string
  readonly path: string
  readonly expectedAfterSha256: string
  readonly currentDiskSha256: string | null
}

export function UndoWritebackStack({
  slot,
  excelSnapshots = [],
  excelSnapshotsLoaded = false,
  defaultOpen = false,
  onChanged,
  onExcelRolledBack,
  onReadExcelSnapshotDiff,
  onRollbackExcelSnapshot,
}: {
  readonly slot?: DesktopEditDraftSlot
  readonly excelSnapshots?: readonly ExcelWritebackSnapshotView[] | undefined
  readonly excelSnapshotsLoaded?: boolean | undefined
  readonly defaultOpen?: boolean | undefined
  readonly onChanged?: () => void
  readonly onExcelRolledBack?: ((path: string) => void) | undefined
  readonly onReadExcelSnapshotDiff?: ((snapshotId: string) => Promise<ExcelDiffSnapshotDiffOutcome>) | undefined
  readonly onRollbackExcelSnapshot?: ((
    reviewId: string,
    options?: { readonly forceOverwriteConflict?: boolean },
  ) => Promise<ExcelRollbackActionResult>) | undefined
}): ReactNode {
  const [open, setOpen] = useState(defaultOpen)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [openExcelDiffId, setOpenExcelDiffId] = useState<string | null>(null)
  const [loadedExcelDiffs, setLoadedExcelDiffs] = useState<Readonly<Record<string, ExcelWritebackSnapshotDiffView>>>({})
  const [pendingConflict, setPendingConflict] = useState<PendingExcelConflict | null>(null)
  const [restoredExcelIds, setRestoredExcelIds] = useState<ReadonlySet<string>>(() => new Set())
  const [openDiff, setOpenDiff] = useState<{
    readonly draftId: string
    readonly diff: DesktopEditDraftDiff
  } | null>(null)

  const snapshotKey = (snap: ExcelWritebackSnapshotView): string => snap.snapshotId ?? snap.reviewId
  const snapshots: readonly WritebackSnapshotDraft[] = slot?.state === 'read'
    ? [...slot.drafts.filter(isWritebackSnapshot)].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    : []
  const excelRows = [...excelSnapshots].sort((a, b) => (b.createdAt ?? b.writtenAt).localeCompare(a.createdAt ?? a.writtenAt))
  const effectiveExcelRollbackable = excelRows.filter((snap) => snap.undoState === 'available' && !restoredExcelIds.has(snapshotKey(snap))).length
  const totalSnapshots = snapshots.length + excelRows.length
  const rollbackableCount = snapshots.filter((draft) => draft.writeback.state === 'written').length + effectiveExcelRollbackable

  const statusBadgeText = slot === undefined && excelRows.length === 0 && !excelSnapshotsLoaded
    ? '未读取'
    : slot !== undefined && slot.state !== 'read' && excelRows.length === 0 && !excelSnapshotsLoaded
      ? '未关联事项'
      : rollbackableCount > 0
        ? `${String(rollbackableCount)} 条可回滚`
        : totalSnapshots > 0
          ? `已全部回滚（${String(totalSnapshots)}）`
          : '暂无写回快照'

  const toggleExcelDiff = async (snapshot: ExcelWritebackSnapshotView): Promise<void> => {
    if (busyId !== null) return
    const key = snapshotKey(snapshot)
    if (openExcelDiffId === key) {
      setOpenExcelDiffId(null)
      return
    }
    setOpenExcelDiffId(key)
    if (onReadExcelSnapshotDiff === undefined || loadedExcelDiffs[key] !== undefined) return
    setBusyId(`excel-diff:${key}`)
    try {
      const outcome = await onReadExcelSnapshotDiff(key)
      if (outcome.state === 'snapshot-diff') {
        setLoadedExcelDiffs((prev) => ({ ...prev, [key]: outcome.diff }))
      }
    } finally {
      setBusyId(null)
    }
  }

  const runExcelRollback = async (
    snapshot: ExcelWritebackSnapshotView,
    forceOverwriteConflict = false,
  ): Promise<void> => {
    if (busyId !== null || onRollbackExcelSnapshot === undefined) return
    const key = snapshotKey(snapshot)
    setBusyId(`excel-undo:${key}`)
    setNote('')
    try {
      const outcome = forceOverwriteConflict
        ? await onRollbackExcelSnapshot(key, { forceOverwriteConflict: true })
        : await onRollbackExcelSnapshot(key)
      if (outcome.ok) {
        setPendingConflict((prev) => (prev?.snapshotId === key ? null : prev))
        setRestoredExcelIds((prev) => new Set(prev).add(key))
        setOpenExcelDiffId((prev) => (prev === key ? null : prev))
        const backupNote = outcome.conflictBackupFileName !== undefined
          ? `；已先保存外部修改保护备份（${outcome.conflictBackupFileName}）`
          : ''
        setNote(`已回滚「${snapshot.path}」至写前备份${outcome.receiptRef ? `（记录 ${outcome.receiptRef}）` : ''}${backupNote}。`)
        onExcelRolledBack?.(snapshot.path)
        onChanged?.()
        return
      }
      if (outcome.conflict === true || outcome.code === 'excel-rollback-target-modified') {
        setPendingConflict({
          snapshotId: key,
          path: snapshot.path,
          expectedAfterSha256: outcome.expectedAfterSha256 ?? snapshot.afterSha256 ?? snapshot.draftSha256,
          currentDiskSha256: outcome.currentDiskSha256 !== undefined
            ? outcome.currentDiskSha256
            : (snapshot.currentDiskSha256 ?? null),
        })
        setNote('检测到目标文件在写回后已被外部修改，请确认是否覆盖外部修改后再回滚。')
        return
      }
      const code = outcome.code ?? 'excel-rollback-failed'
      const knownCopy = (code.startsWith('excel-') || code.startsWith('backup-')) ? excelDiffRefusalText(code) : null
      setNote(knownCopy ?? explainRefusal('一键回滚没成功', code, '原文件没有改动。'))
    } finally {
      setBusyId(null)
    }
  }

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
          <span className="ws-undo-subtitle">每次修改自动留存快照</span>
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
          {slot === undefined && excelRows.length === 0 && !excelSnapshotsLoaded ? (
            <p className="workspace-note" role="status">写回堆栈尚未读取。这不代表没有写回记录。</p>
          ) : slot !== undefined && slot.state !== 'read' && excelRows.length === 0 && !excelSnapshotsLoaded ? (
            <p className="workspace-note" role="status">先选中一个进行中的事项，再查看对应的写回快照堆栈。</p>
          ) : totalSnapshots === 0 ? (
            <p className="workspace-note" role="status">当前事项还没有已落盘的写回快照。完成一次确认回写后，可在这里预览差异或一键回滚。</p>
          ) : (
            <ul className="ws-undo-list" aria-label="写回快照列表">
              {excelRows.map((snapshot) => {
                const key = snapshotKey(snapshot)
                const isRestored = snapshot.undoState === 'restored' || restoredExcelIds.has(key)
                const showingExcelDiff = openExcelDiffId === key
                const richDiff = loadedExcelDiffs[key]
                const conflictActive = pendingConflict?.snapshotId === key
                const hasDiskConflict = !isRestored && (snapshot.diskConflict === true || conflictActive)
                const beforeSha = snapshot.beforeSha256 ?? snapshot.originalSha256
                const afterSha = snapshot.afterSha256 ?? snapshot.draftSha256
                const cellCount = snapshot.changedCellsCount ?? richDiff?.changedCellsCount
                const expert = resolveSnapshotExpert(snapshot.path)
                return (
                  <li
                    key={`xlsx:${key}`}
                    className="ws-undo-row"
                    data-writeback-state={isRestored ? 'undone' : 'written'}
                    data-writeback-source="excel"
                    {...(hasDiskConflict ? { 'data-disk-conflict': 'true' } : {})}
                  >
                    <div className="ws-undo-row-main">
                      <div>
                        <strong>{snapshot.path}</strong>
                        <span className="ws-undo-expert" data-snapshot-expert={expert.id}>
                          <ExpertPortrait expertId={expert.id} alias={expert.alias} size={24} />
                          <span>{expert.alias}</span>
                        </span>
                        <span className="ws-undo-state-pill" data-state={isRestored ? 'undone' : 'written'}>
                          {isRestored ? '已恢复写前备份' : '可回滚'}
                        </span>
                        {hasDiskConflict ? (
                          <span className="ws-undo-state-pill" data-state="conflict">
                            磁盘已被外部修改
                          </span>
                        ) : null}
                      </div>
                      <small className="page-note ws-undo-meta tnum">
                        {`${snapshot.path} · 表格隔离审查写前快照${cellCount !== undefined ? ` · 变更 ${String(cellCount)} 格` : ''} · 原指纹 ${shortDigest(beforeSha)} → ${shortDigest(afterSha)} · ${snapshot.createdAt ?? snapshot.writtenAt}`}
                      </small>
                    </div>
                    <div className="ws-undo-row-actions">
                      <button
                        type="button"
                        className="text-button"
                        aria-label={`预览写回差异 ${snapshot.path}`}
                        disabled={busyId !== null}
                        onClick={() => { void toggleExcelDiff(snapshot) }}
                      >
                        {busyId === `excel-diff:${key}` ? '读取差异中…' : showingExcelDiff ? '收起差异' : '预览差异'}
                      </button>
                      {!isRestored && onRollbackExcelSnapshot !== undefined ? (
                        <button
                          type="button"
                          className="primary-button"
                          aria-label={`一键回滚 ${snapshot.path}`}
                          disabled={busyId !== null}
                          onClick={() => { void runExcelRollback(snapshot, false) }}
                        >
                          {busyId === `excel-undo:${key}` ? '回滚中…' : '一键回滚'}
                        </button>
                      ) : null}
                    </div>
                    {conflictActive && pendingConflict !== null ? (
                      <div
                        className="ws-undo-conflict"
                        role="alert"
                        aria-label={`回滚冲突确认 ${snapshot.path}`}
                        data-reason="excel-rollback-target-modified"
                      >
                        <p className="workspace-note">
                          {`检测到「${snapshot.path}」在写回后已被外部修改（写后指纹 ${shortDigest(pendingConflict.expectedAfterSha256)}，当前磁盘指纹 ${pendingConflict.currentDiskSha256 !== null ? shortDigest(pendingConflict.currentDiskSha256) : '文件缺失'}）。确认覆盖将先为当前外部修改版保存保护备份，再按写前字节恢复。`}
                        </p>
                        <div className="ws-undo-row-actions">
                          <button
                            type="button"
                            className="text-button"
                            aria-label={`确认覆盖并回滚 ${snapshot.path}`}
                            disabled={busyId !== null}
                            onClick={() => { void runExcelRollback(snapshot, true) }}
                          >
                            确认覆盖并回滚
                          </button>
                          <button
                            type="button"
                            className="text-button"
                            aria-label={`取消回滚 ${snapshot.path}`}
                            disabled={busyId !== null}
                            onClick={() => { setPendingConflict(null); setNote('已取消覆盖回滚；当前磁盘文件保持不变。') }}
                          >
                            取消回滚
                          </button>
                        </div>
                      </div>
                    ) : null}
                    {showingExcelDiff ? (
                      <div className="ws-undo-diff" role="region" aria-label={`写回差异预览 ${snapshot.path}`}>
                        {richDiff !== undefined && richDiff.rows.length > 0 ? (
                          <>
                            <p className="workspace-note">
                              {`写前 ${shortDigest(richDiff.beforeSha256)} → 写后 ${shortDigest(richDiff.afterSha256)} · 共 ${String(richDiff.changedCellsCount)} 处单元格变更（${String(richDiff.rows.length)} 行）`}
                              {richDiff.diskConflict ? ' · 当前磁盘文件又有外部修改' : ''}
                            </p>
                            <pre className="edit-draft-diff-body">
                              {richDiff.rows.map((row) => {
                                const cellSummary = row.cells.map((cell) => {
                                  const before = `${cell.oldValue ?? '—'}${cell.oldFormula !== null ? ` (=${cell.oldFormula})` : ''}`
                                  const after = `${cell.newValue ?? '—'}${cell.newFormula !== null ? ` (=${cell.newFormula})` : ''}`
                                  return `  ${cell.sheetName}!${cell.cellRef}: ${before} → ${after}${cell.deltaText !== undefined ? ` (${cell.deltaText})` : ''}`
                                }).join('\n')
                                return `[${row.sheetName} 第 ${String(row.rowNumber)} 行]\n${cellSummary}`
                              }).join('\n')}
                              {richDiff.truncated ? '\n…（已截断）' : ''}
                            </pre>
                          </>
                        ) : (
                          <pre className="edit-draft-diff-body">
                            {snapshot.diffLines.length > 0 ? scrubShaPrefix(snapshot.diffLines.join('\n')) : '（无单元格差异摘要）'}
                          </pre>
                        )}
                      </div>
                    ) : null}
                  </li>
                )
              })}
              {snapshots.map((draft) => {
                const isWritten = draft.writeback.state === 'written'
                const showingDiff = openDiff !== null && openDiff.draftId === draft.draftId
                const expert = resolveSnapshotExpert(draft.path)
                return (
                  <li key={draft.draftId} className="ws-undo-row" data-writeback-state={draft.writeback.state}>
                    <div className="ws-undo-row-main">
                      <div>
                        <strong>{draft.name}</strong>
                        <span className="ws-undo-expert" data-snapshot-expert={expert.id}>
                          <ExpertPortrait expertId={expert.id} alias={expert.alias} size={24} />
                          <span>{expert.alias}</span>
                        </span>
                        <span className="ws-undo-state-pill" data-state={draft.writeback.state}>
                          {isWritten ? '可回滚' : '已恢复写前备份'}
                        </span>
                      </div>
                      <small className="page-note ws-undo-meta tnum">
                        {`${draft.path} · 变更摘要 ${String(draft.sourceCharacters)}→${String(draft.proposedCharacters)} 字 · 版本 ${scrubShaPrefix(draft.basedVersion).slice(0, 12)} · 回执 ${draft.writeback.receiptRef} · ${draft.updatedAt}`}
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
                          className="primary-button"
                          aria-label={`一键回滚 ${draft.name}`}
                          disabled={busyId !== null}
                          onClick={() => { void runRollback(draft) }}
                        >
                          {busyId === `undo:${draft.draftId}` ? '回滚中…' : '一键回滚此版本'}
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
