import { useEffect, useRef, useState, type ReactNode } from 'react'
import { postDesktopMatterLink, type DesktopMatterListItem } from '../client/client.js'
import type { DesktopReadState } from '../session/session-controller.js'
import { describeControlRefusal } from '../session/session-controls.js'
import { describeRosterUnavailable, explainRefusal } from '../ui/reason-copy.js'
import { StatePanel } from '../ui/state-panel.js'
import { batchDesktopMatters, restoreDesktopMatter, type MatterAdminActionResult } from './matter-admin-actions.js'
import { MatterAdminActions } from './matter-admin-actions-view.js'
import { selectDesktopMatter } from './matter-selection.js'
import { matterTriggerText } from './matter-trigger-copy.js'
import { NewMatterPanel } from './new-matter.js'

const MATTER_ADMIN_NOTE = '归档后的事项可以在这里恢复。'

export function MatterSection({ state, currentMatterRef, refresh, prefillWorkspaceId, onEnterSession, onNavigate }: {
  readonly state: DesktopReadState
  readonly currentMatterRef?: string
  readonly refresh?: () => void
  readonly prefillWorkspaceId?: string
  readonly onEnterSession?: () => void
  readonly onNavigate?: (page: '收件' | '进行中' | '成果') => void
}): ReactNode {
  const [selectingMatter, setSelectingMatter] = useState<string | null>(null)
  const [selectionNote, setSelectionNote] = useState('')
  const [linkMatterRef, setLinkMatterRef] = useState('')
  const [linkWorkspaceRef, setLinkWorkspaceRef] = useState('')
  const [linkBusy, setLinkBusy] = useState(false)
  const [linkNote, setLinkNote] = useState('')
  const [newMatterOpen, setNewMatterOpen] = useState(false)
  const [createdMatterRef, setCreatedMatterRef] = useState<string | null>(null)
  const autoSetup = useRef(new Set<string>())
  const [batchTargets, setBatchTargets] = useState<readonly string[]>([])
  const [batchGround, setBatchGround] = useState<'completed' | 'stopped'>('completed')
  const [batchBusy, setBatchBusy] = useState(false)
  const [batchNote, setBatchNote] = useState('')
  const [rowWorkspacePicks, setRowWorkspacePicks] = useState<Record<string, string>>({})
  useEffect(() => {
    if (prefillWorkspaceId !== undefined || state.kind !== 'read') return
    const workspaces = state.workspaces
    if (workspaces?.state === 'read' && workspaces.entries.length === 1 && linkWorkspaceRef === '') {
      setLinkWorkspaceRef(workspaces.entries[0]!.workspaceId)
    }
  }, [state, linkWorkspaceRef, prefillWorkspaceId])
  useEffect(() => {
    if (prefillWorkspaceId !== undefined) setLinkWorkspaceRef(prefillWorkspaceId)
  }, [prefillWorkspaceId])
  useEffect(() => {
    if (createdMatterRef !== null || state.kind !== 'read') return
    const matterList = state.matterList
    if (matterList?.state !== 'read' || linkMatterRef !== '') return
    const candidates = matterList.items.filter((item) => item.lifecycle === 'active' && item.matterRef !== null
      && item.matterRef !== '' && item.matterRef.trim() === item.matterRef)
    if (candidates.length === 1) setLinkMatterRef(candidates[0]!.matterRef!)
  }, [state, linkMatterRef, createdMatterRef])
  // P1-T21: every hook in this component must run on every render. The read-state fields are
  // therefore read before the early returns, so the auto-bind effect below stays unconditional.
  const read = state.kind === 'read' ? state : undefined
  const { matterList, matterAdmin, matterLinks, workspaces, activeContext } = read ?? {}
  // P1-T3: immediately after creation, bind the one available workspace automatically. With zero
  // or several workspaces the choice is the user's; the row is prefilled and the note says why.
  useEffect(() => {
    const created = createdMatterRef
    if (created === null || autoSetup.current.has(created)) return
    if (activeContext?.state === 'active') {
      autoSetup.current.add(created)
      if (activeContext.matterId === created) {
        setCreatedMatterRef(null)
        setLinkNote('执行环境已就绪：默认工作区已绑定，事项已选为当前上下文。')
      }
      return
    }
    if (workspaces?.state !== 'read' || activeContext?.state !== 'inactive') return
    if (workspaces.entries.length !== 1) {
      setLinkMatterRef(created)
      setLinkNote(workspaces.entries.length === 0
        ? '事项已创建：当前没有可用工作区。先到「工作区」页接入一个工作区，再回到这里完成关联。'
        : '事项已创建：选择一个工作区，然后点击“关联、设为默认并选择”。')
      return
    }
    autoSetup.current.add(created)
    const workspaceRef = workspaces.entries[0]!.workspaceId
    setLinkMatterRef(created)
    setLinkWorkspaceRef(workspaceRef)
    void linkAndSelect(created, workspaceRef).then((ok) => { if (ok) setCreatedMatterRef(null) })
  }, [createdMatterRef, workspaces, activeContext, linkBusy])
  if (read === undefined) return null
  if (matterList === undefined && matterAdmin === undefined && matterLinks?.state !== 'unavailable') return null
  const linkCandidates = matterList?.state === 'read'
    ? matterList.items.filter((item) => item.lifecycle === 'active' && item.matterRef !== null
      && item.matterRef !== '' && item.matterRef.trim() === item.matterRef)
    : []
  const workspaceCandidates = workspaces?.state === 'read'
    ? workspaces.order.flatMap((id) => workspaces.entries.filter((entry) => entry.workspaceId === id))
    : []
  const canLink = activeContext?.state === 'inactive'
    && linkCandidates.some((item) => item.matterRef === linkMatterRef)
    && workspaceCandidates.some((entry) => entry.workspaceId === linkWorkspaceRef)
  const runBatchAdmin = (action: () => Promise<MatterAdminActionResult>, done: string): void => {
    if (batchBusy) return
    setBatchBusy(true)
    void action().then((result) => {
      setBatchNote(result.ok ? done : describeControlRefusal(result.code) ?? explainRefusal('未受理', result.code ?? 'unknown'))
      setBatchBusy(false)
      if (result.ok) setBatchTargets([])
      refresh?.()
    })
  }
  const selectMatter = (matterId: string, expectedContextGeneration: number): void => {
    if (selectingMatter !== null) return
    setSelectingMatter(matterId)
    setSelectionNote('')
    void selectDesktopMatter(matterId, expectedContextGeneration).then((result) => {
      setSelectingMatter(null)
      if (result.state === 'selected') refresh?.()
      else setSelectionNote(describeControlRefusal(result.code) ?? explainRefusal('事项选择未完成', result.code))
    })
  }
  // P1-T3: one action binds the matter to a workspace, marks that link default and selects the
  // matter as the active context. Automatic handoff after creation reuses exactly this path.
  const linkAndSelect = async (matterRef: string, workspaceRef: string): Promise<boolean> => {
    if (linkBusy || (activeContext?.state !== 'inactive' && activeContext?.state !== 'active')) return false
    const expectedContextGeneration = activeContext.contextGeneration
    setLinkBusy(true)
    setLinkNote('')
    try {
      const linked = await postDesktopMatterLink('link', matterRef, workspaceRef)
      if (!linked.ok) { setLinkNote(describeControlRefusal(linked.code) ?? explainRefusal('事项关联未完成', linked.code, '；可重试。')); return false }
      const defaulted = await postDesktopMatterLink('set-default', matterRef, workspaceRef)
      if (!defaulted.ok) { setLinkNote(describeControlRefusal(defaulted.code) ?? explainRefusal('默认工作区未设置', defaulted.code, '；可重试。')); return false }
      const selected = await selectDesktopMatter(matterRef, expectedContextGeneration)
      if (selected.state !== 'selected') { setLinkNote(describeControlRefusal(selected.code) ?? explainRefusal('事项选择未完成', selected.code, '；可重试。')); return false }
      setLinkNote('执行环境已就绪：默认工作区已绑定，事项已选为当前上下文。')
      refresh?.()
      return true
    } finally {
      setLinkBusy(false)
    }
  }
  const linkAndSelectMatter = (): void => {
    if (!canLink) return
    void linkAndSelect(linkMatterRef, linkWorkspaceRef)
  }
  const matterStartAction = (item: DesktopMatterListItem): ReactNode => {
    const matterRef = item.matterRef
    if (item.lifecycle !== 'active' || matterRef === null || matterRef === '' || matterRef.trim() !== matterRef) return null
    if (activeContext?.state === 'active' && activeContext.matterId === matterRef) {
      return <button type="button" className="text-button" disabled aria-label={`当前事项 ${item.title}`}>当前事项</button>
    }
    const generation = activeContext !== undefined && activeContext.state !== 'unavailable' ? activeContext.contextGeneration : null
    const busy = selectingMatter !== null || linkBusy
    const linksRead = matterLinks?.state === 'read'
    const rowLinks = linksRead ? matterLinks.links.filter(link => link.matterRef === matterRef) : []
    const rowLink = rowLinks.find(link => link.isDefault) ?? rowLinks[0]
    const canAct = generation !== null && !busy
    if (linksRead && rowLink === undefined && workspaces?.state === 'read' && workspaces.entries.length > 1) {
      const picked = rowWorkspacePicks[matterRef] ?? ''
      const pickValid = workspaceCandidates.some(entry => entry.workspaceId === picked)
      return <>
        <select className="matter-row-ws-pick" aria-label={`为 ${item.title} 选择工作区`} value={picked}
          disabled={!canAct}
          onChange={event => setRowWorkspacePicks(current => ({ ...current, [matterRef]: event.currentTarget.value }))}>
          <option value="">选择工作区</option>
          {workspaceCandidates.map(entry => <option key={entry.workspaceId} value={entry.workspaceId}>{entry.title}</option>)}
        </select>
        <button type="button" className="text-button" disabled={!canAct || !pickValid} aria-label={`开始 ${item.title}`}
          onClick={() => {
            if (!pickValid) return
            void linkAndSelect(matterRef, picked).then((ok) => {
              if (ok) setRowWorkspacePicks(current => { const next = { ...current }; delete next[matterRef]; return next })
            })
          }}>开始</button>
      </>
    }
    let label = '选择事项'
    let onClick: (() => void) | undefined
    let disabled = true
    let hint: string | undefined
    if (generation !== null && !busy && linksRead) {
      if (rowLink?.isDefault === true) { label = '设为当前'; onClick = () => selectMatter(matterRef, generation); disabled = false }
      else if (rowLink !== undefined) { label = '设为默认并开始'; onClick = () => { void linkAndSelect(matterRef, rowLink.workspaceRef) }; disabled = false }
      else if (workspaces?.state === 'read' && workspaces.entries.length === 1) {
        label = '关联并开始'; onClick = () => { void linkAndSelect(matterRef, workspaces.entries[0]!.workspaceId) }; disabled = false
      } else if (workspaces?.state === 'read' && workspaces.entries.length === 0) { label = '关联并开始'; hint = '先到上方接入一个工作区' }
      else { label = '关联并开始' }
    }
    return <button type="button" className="text-button" disabled={disabled} {...(hint === undefined ? {} : { title: hint })}
      aria-label={`${label} ${item.title}`} onClick={onClick}>{label}</button>
  }
  return <section className="matter-section" aria-label="事项">
    <h2>事项</h2>
    {matterLinks !== undefined && matterLinks.state !== 'read'
      ? <p className="workspace-note" role="status" data-reason={matterLinks.code ?? 'matter-links-unavailable'}>事项与工作区的关联暂时读不出来。</p>
      : null}
    {matterList !== undefined && (matterList.state !== 'read'
      ? <StatePanel tone="unavailable" icon="refresh" reason={matterList.code ?? 'matter-list-unavailable'}
        {...describeRosterUnavailable(matterList.code)}
        {...(refresh === undefined ? {} : { primary: { label: '重试', ariaLabel: '重新读取事项列表', onClick: refresh } })} />
      : <div className="matter-roster" aria-label="事项名册">
        <p className="control-note matter-partition-links" role="status">
          按状态查看事项：
          <button type="button" className="text-button" onClick={() => onNavigate?.('收件')}>收件</button>
          <button type="button" className="text-button" onClick={() => onNavigate?.('进行中')}>进行中</button>
          <button type="button" className="text-button" onClick={() => onNavigate?.('成果')}>成果</button>
        </p>
        {matterList.items.length === 0
          ? <div className="workspace-note" role="status">
            <span>当前没有事项。</span>
            <button type="button" className="text-button" aria-label="新建事项"
              disabled={refresh === undefined} onClick={() => setNewMatterOpen(true)}>＋ 新建事项</button>
          </div>
          : <div className="workspace-note" role="status">
            <button type="button" className="text-button" aria-label="新建事项"
              disabled={refresh === undefined} onClick={() => setNewMatterOpen(true)}>＋ 新建事项</button>
            {activeContext?.state === 'active' && onEnterSession !== undefined
              ? <button type="button" className="text-button" aria-label="进入当前事项会话"
                onClick={onEnterSession}>进入当前事项会话</button>
              : null}
          </div>}
        {matterList.items.length === 0
          ? null
          : <ul className="workspace-list" aria-label="事项列表">{matterList.items.map(item => {
            const triggerText = matterTriggerText(item.triggers)
            return <li key={item.itemId} className="matter-row" data-matter-partition={item.partition}>
            <strong>{item.title}</strong>
            <span className="control-item-badge">{item.partition === 'action' ? '待我处理' : item.partition === 'in-progress' ? '进行中' : '验收'}</span>
            {item.lifecycle === 'archived' ? <span className="control-item-badge">已归档</span> : null}
            {item.workspaceTitle !== null && item.workspaceTitle !== ''
              ? <small className="matter-row-workspace">{`工作区 ${item.workspaceTitle}`}</small>
              : null}
            {triggerText === null ? null : <small>{`触发：${triggerText}`}</small>}
            {matterStartAction(item)}
            </li>})}</ul>}
        {selectionNote !== '' ? <p className="workspace-note" role="status">{selectionNote}</p> : null}
        {linkNote !== '' ? <p className="workspace-note" role="status">{linkNote}</p> : null}
        {(activeContext?.state === 'inactive' || (activeContext?.state === 'active' && linkCandidates.length > 0))
          ? <details className="matter-admin-details">
            <summary>工作区关联管理</summary>
            <div className="matter-admin-actions" aria-label="事项关联与选择">
          <label className="workspace-create-field">事项
            <select aria-label="关联事项" value={linkMatterRef} disabled={linkBusy || selectingMatter !== null}
              onChange={event => setLinkMatterRef(event.currentTarget.value)}>
              <option value="">选择事项</option>
              {linkCandidates.map(item => <option key={item.itemId} value={item.matterRef!}>{item.title}</option>)}
            </select>
          </label>
          <label className="workspace-create-field">工作区
            <select aria-label="关联工作区" value={linkWorkspaceRef} disabled={linkBusy || selectingMatter !== null}
              onChange={event => setLinkWorkspaceRef(event.currentTarget.value)}>
              <option value="">选择工作区</option>
              {workspaceCandidates.map(entry => <option key={entry.workspaceId} value={entry.workspaceId}>{entry.title}</option>)}
            </select>
          </label>
          <button type="button" className="text-button" aria-label="关联并选择事项"
            disabled={!canLink || linkBusy || selectingMatter !== null} onClick={linkAndSelectMatter}>关联、设为默认并选择</button>
          <button type="button" className="text-button" aria-label="解除事项工作区关联"
            disabled={!canLink || linkBusy || selectingMatter !== null}
            onClick={() => {
              if (!canLink || linkBusy) return
              setLinkBusy(true); setLinkNote('')
              void postDesktopMatterLink('unlink', linkMatterRef, linkWorkspaceRef).then((res) => {
                setLinkBusy(false)
                if (res.ok) { setLinkNote('已解除该事项与工作区的关联。'); refresh?.() }
                else setLinkNote(explainRefusal('解除关联未完成', res.code))
              })
            }}>解除关联</button>
          <button type="button" className="text-button" aria-label="清除事项默认工作区"
            disabled={linkMatterRef === '' || linkBusy || selectingMatter !== null}
            onClick={() => {
              if (linkMatterRef === '' || linkBusy) return
              setLinkBusy(true); setLinkNote('')
              void postDesktopMatterLink('set-default', linkMatterRef, null).then((res) => {
                setLinkBusy(false)
                if (res.ok) { setLinkNote('已清除该事项的默认工作区。'); refresh?.() }
                else setLinkNote(explainRefusal('清除默认工作区未完成', res.code))
              })
            }}>清除默认</button>
            {workspaces?.state !== 'read' || matterLinks?.state !== 'read'
              ? <p className="workspace-note" role="status">工作区或关联暂时读不出来，现在不能设置默认工作区。</p>
              : null}
            </div>
          </details> : null}
      </div>)}
    {newMatterOpen
      ? <NewMatterPanel
        onCreated={(matterRef) => { setNewMatterOpen(false); setCreatedMatterRef(matterRef); refresh?.() }}
        onCancel={() => setNewMatterOpen(false)} />
      : null}
    {matterAdmin !== undefined && (matterAdmin.state !== 'read'
      ? <p className="workspace-note" role="status">归档记录暂时没加载出来，请稍后重试。</p>
      : <details className="matter-drawer matter-admin-drawer">
        <summary>归档与批量管理</summary>
        <div className="matter-admin-card" aria-label="任务管理">
          {matterAdmin.entries.length === 0 ? null : <ul className="workspace-list" aria-label="已归档事项">
            {matterAdmin.entries.map(entry => <li key={entry.matterRef} className="matter-row">
              <strong>{entry.matterRef}</strong>
              <span className="control-item-badge">{entry.ground === 'completed' ? '已完成' : '已停止'}</span>
              <small>{entry.archivedAt}</small>
              {refresh !== undefined
                ? <button type="button" className="text-button" aria-label={`恢复已归档任务 ${entry.matterRef}`} disabled={batchBusy}
                  onClick={() => runBatchAdmin(() => restoreDesktopMatter(entry.matterRef), `已提交恢复 ${entry.matterRef}。`)}>恢复此任务</button>
                : null}
            </li>)}</ul>}
          {refresh !== undefined && (linkCandidates.length > 0 || matterAdmin.entries.length > 0)
            ? <div className="matter-admin-actions" aria-label="事项批量管理">
              <ul className="workspace-list" aria-label="批量候选事项">
                {[
                  ...linkCandidates.map((c) => ({ ref: c.matterRef!, label: `${c.title}（活动）` })),
                  ...matterAdmin.entries.map((e) => ({ ref: e.matterRef, label: `${e.matterRef}（已归档）` })),
                ].map((item) => {
                  const picked = batchTargets.includes(item.ref)
                  return <li key={item.ref} className="matter-row">
                    <button type="button" className="text-button" aria-label={`${picked ? '取消勾选批量事项' : '勾选批量事项'} ${item.ref}`}
                      aria-pressed={picked} disabled={batchBusy}
                      onClick={() => setBatchTargets(picked ? batchTargets.filter((r) => r !== item.ref) : [...batchTargets, item.ref].slice(0, 32))}>
                      {picked ? `已选：${item.label}` : item.label}
                    </button>
                  </li>
                })}
              </ul>
              <label className="control-note">归档依据
                <select aria-label="批量归档依据" value={batchGround} disabled={batchBusy}
                  onChange={(event) => setBatchGround(event.currentTarget.value === 'stopped' ? 'stopped' : 'completed')}>
                  <option value="completed">已完成</option><option value="stopped">已停止</option></select>
              </label>
              <button type="button" className="text-button" aria-label="批量归档所选事项"
                disabled={batchBusy || batchTargets.length === 0}
                onClick={() => runBatchAdmin(() => batchDesktopMatters('archive', batchTargets, batchGround), `已提交批量归档（${batchGround === 'completed' ? '完成' : '停止'}）。`)}>归档所选</button>
              <button type="button" className="text-button" aria-label="批量恢复所选事项"
                disabled={batchBusy || batchTargets.length === 0}
                onClick={() => runBatchAdmin(() => batchDesktopMatters('restore', batchTargets), '已提交批量恢复。')}>恢复所选</button>
              {batchNote !== '' ? <p className="workspace-note" role="status">{batchNote}</p> : null}
            </div>
            : null}
          {matterAdmin.rename === null ? null
            : <p className="control-note">{`最近改名：${matterAdmin.rename.requested} → ${matterAdmin.rename.effective}`}</p>}
          {matterAdmin.batch === null ? null
            : <p className="control-note">{`最近批量（${matterAdmin.batch.operation === 'archive' ? '归档' : '恢复'}）：共 ${String(matterAdmin.batch.rows.length)} 项 · 成功 ${String(matterAdmin.batch.okCount)} / 未成功 ${String(matterAdmin.batch.refusedCount)}`}</p>}
          {matterAdmin.trail.length === 0 ? null : <ul className="workspace-list" aria-label="事项管理轨迹">
            {matterAdmin.trail.slice(-6).map((record, index) => <li key={index} className="matter-row">
              <small>{`${record.at} · ${record.action === 'archive' ? '归档' : '恢复'} ${record.matterRef}`}</small>
            </li>)}</ul>}
          {currentMatterRef !== undefined && refresh !== undefined
            ? <MatterAdminActions matterRef={currentMatterRef}
              archived={matterAdmin.entries.some(entry => entry.matterRef === currentMatterRef)}
              refresh={refresh} />
            : null}
          <p className="control-note" role="status">{MATTER_ADMIN_NOTE}</p>
        </div>
      </details>)}
  </section>
}
