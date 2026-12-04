import { useState, type ReactNode } from 'react'
import { archiveDesktopMatter, renameDesktopMatter, restoreDesktopMatter, type MatterAdminActionResult } from './matter-admin-actions.js'
import { describeControlRefusal } from '../session/session-controls.js'
import { explainRefusal } from '../ui/reason-copy.js'

/** L1-A.2 (ADR-0320): the real action entries — rename / archive / restore for the CURRENT
 *  matter (the active context's matterRef), all riding the admitted route. The read-backs below
 *  refresh through the page's retry after every attempt; the note vocabulary is the shared
 *  protected-effect refusal copy. */
export function MatterAdminActions({ matterRef, archived, refresh }: {
  readonly matterRef: string
  readonly archived: boolean
  readonly refresh: () => void
}): ReactNode {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [title, setTitle] = useState('')
  const [ground, setGround] = useState<'completed' | 'stopped'>('completed')
  const run = (action: () => Promise<MatterAdminActionResult>, done: string): void => {
    if (busy) return
    setBusy(true)
    void action().then((result) => {
      setNote(result.ok ? done : describeControlRefusal(result.code) ?? explainRefusal('未受理', result.code ?? 'unknown'))
      setBusy(false)
      refresh()
    })
  }
  return <div className="matter-admin-actions" aria-label="事项管理动作">
    <input type="text" aria-label="事项新名称" placeholder="新名称" value={title} disabled={busy}
      onChange={event => setTitle(event.currentTarget.value)} />
    <button type="button" className="text-button" aria-label="重命名当前任务"
      disabled={busy || title.trim() === ''}
      onClick={() => run(() => renameDesktopMatter(matterRef, title.trim()), '已提交改名。')}>重命名</button>
    {archived
      ? <button type="button" className="text-button" aria-label="恢复当前任务" disabled={busy}
        onClick={() => run(() => restoreDesktopMatter(matterRef), '已提交恢复。')}>恢复</button>
      : <>
        <label className="control-note">归档原因
          <select aria-label="归档原因" value={ground} disabled={busy} onChange={event => setGround(event.currentTarget.value === 'stopped' ? 'stopped' : 'completed')}>
            <option value="completed">已完成</option>
            <option value="stopped">已停止</option>
          </select>
        </label>
        <button type="button" className="text-button" aria-label="归档当前任务" disabled={busy}
          onClick={() => run(() => archiveDesktopMatter(matterRef, ground), '已提交归档。')}>归档</button>
      </>}
    {note !== '' && <p className="workspace-note" role="status">{note}</p>}
  </div>
}
