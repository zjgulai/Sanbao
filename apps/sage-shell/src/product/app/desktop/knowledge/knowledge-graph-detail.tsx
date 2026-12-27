/** E2E-08 (A05): interactive business-entity detail & mutation panel for KnowledgeGraphView. */
import { useState, type ReactNode } from 'react'

import {
  postKnowledgeGraph,
  type DesktopGraphEntity,
  type DesktopGraphFact,
  type GraphEntityType,
  type GraphFactMutation,
} from './graph-directory.js'

const TYPE_LABEL: Record<GraphEntityType, string> = {
  market: '市场', competitor: '竞品', regulation: '法规',
  product: '产品', channel: '渠道', matter: '任务',
}

export interface RelatedGraphEdgeRow {
  readonly edgeId: string
  readonly otherId?: string
  readonly kind: string
  readonly other: string
}

export function KnowledgeGraphDetailPanel({
  entity,
  facts,
  related,
  sources,
  onReload,
  onDeleted,
  onStartAddEdge,
  onSelectNode,
}: {
  readonly entity: DesktopGraphEntity
  readonly facts: readonly DesktopGraphFact[]
  readonly related: readonly RelatedGraphEdgeRow[]
  readonly sources: readonly string[]
  readonly onReload: () => void
  readonly onDeleted: () => void
  readonly onStartAddEdge: (fromId: string) => void
  readonly onSelectNode?: (nodeId: string) => void
}): ReactNode {
  const [editing, setEditing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [editTitle, setEditTitle] = useState(entity.title)
  const [editSummary, setEditSummary] = useState(entity.summary ?? '')
  const [factDrafts, setFactDrafts] = useState<readonly DesktopGraphFact[]>(facts)
  const [newFactText, setNewFactText] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const beginEdit = () => {
    setEditTitle(entity.title)
    setEditSummary(entity.summary ?? '')
    setFactDrafts(facts)
    setNewFactText('')
    setConfirmDelete(false)
    setNotice(null)
    setEditing(true)
  }

  const toggleFactStatus = (index: number) => {
    setFactDrafts((prev) => prev.map((fact, idx) => idx === index
      ? { ...fact, status: fact.status === 'current' ? 'superseded' : 'current' }
      : fact))
  }

  const saveEdit = () => {
    if (busy || editTitle.trim() === '') return
    const nextFacts: GraphFactMutation[] = factDrafts.map((fact) => ({
      text: fact.text,
      ...(fact.source === null ? {} : { source: fact.source }),
      ...(fact.at === null ? {} : { at: fact.at }),
      status: fact.status,
    }))
    if (newFactText.trim() !== '') {
      nextFacts.push({ text: newFactText.trim(), status: 'current' })
    }
    setBusy(true)
    setNotice(null)
    void postKnowledgeGraph({
      action: 'entity-update',
      entityId: entity.entityId,
      title: editTitle.trim(),
      summary: editSummary.trim() === '' ? null : editSummary.trim(),
      facts: nextFacts,
    }).then((res) => {
      setBusy(false)
      if (res.state === 'saved') {
        setEditing(false)
        setNewFactText('')
        setNotice('已保存实体更新。')
        onReload()
      } else {
        setNotice(res.message ?? '更新实体未完成。')
      }
    })
  }

  const removeEntity = () => {
    if (busy) return
    setBusy(true)
    setNotice(null)
    void postKnowledgeGraph({ action: 'entity-remove', entityId: entity.entityId }).then((res) => {
      setBusy(false)
      if (res.state === 'saved') {
        onDeleted()
        onReload()
      } else {
        setConfirmDelete(false)
        setNotice(res.message ?? '删除实体未完成。')
      }
    })
  }

  const removeEdge = (edgeId: string) => {
    if (busy) return
    setBusy(true)
    setNotice(null)
    void postKnowledgeGraph({ action: 'edge-remove', edgeId }).then((res) => {
      setBusy(false)
      if (res.state === 'saved') {
        setNotice('已解除该关联关系。')
        onReload()
      } else {
        setNotice(res.message ?? '解除关系未完成。')
      }
    })
  }

  return <>
    <h3>{entity.title}</h3>
    <p className="kg-detail-meta">{TYPE_LABEL[entity.type]} · {entity.status === 'current' ? '当前有效' : '已被取代'}</p>
    <div className="knowledge-graph-toolbar">
      <button type="button" className="text-button" aria-label="编辑图谱实体" title={editing ? '取消编辑实体' : '编辑图谱实体'} disabled={busy}
        onClick={() => { if (editing) setEditing(false); else beginEdit() }}>{editing ? '取消编辑' : '编辑实体'}</button>
      <button type="button" className="text-button" aria-label="添加到关联关系" title="添加到关联关系" disabled={busy}
        onClick={() => onStartAddEdge(entity.entityId)}>+ 添加关联</button>
      <button type="button" className="text-button" aria-label="删除图谱实体" title="删除图谱实体" disabled={busy}
        onClick={() => { setConfirmDelete((cur) => !cur); setNotice(null) }}>删除实体</button>
    </div>
    {confirmDelete
      ? <div className="knowledge-graph-filters" role="region" aria-label="删除实体确认">
        <span className="page-note">确认删除实体「{entity.title}」？</span>
        <button type="button" className="text-button" aria-label="确认删除图谱实体" title="确认删除图谱实体" disabled={busy}
          onClick={removeEntity}>确认删除实体</button>
        <button type="button" className="text-button" aria-label="取消删除图谱实体" title="取消删除图谱实体" disabled={busy}
          onClick={() => setConfirmDelete(false)}>取消</button>
      </div>
      : null}
    {notice !== null ? <p className="page-note" role="status">{notice}</p> : null}
    {editing
      ? <div className="knowledge-graph-filters" role="region" aria-label="编辑图谱实体表单">
        <input aria-label="编辑实体名称" placeholder="实体名称" value={editTitle} disabled={busy}
          onChange={(event) => setEditTitle(event.currentTarget.value)} />
        <input aria-label="编辑实体摘要" placeholder="实体摘要（可选）" value={editSummary} disabled={busy}
          onChange={(event) => setEditSummary(event.currentTarget.value)} />
        {factDrafts.length > 0
          ? <ul className="kg-facts">
            {factDrafts.map((fact, index) => (
              <li key={index} className={fact.status === 'superseded' ? 'kg-fact-superseded' : ''}>
                <span>{fact.text}</span>
                <button type="button" className="text-button" aria-label={`切换事实状态 ${String(index + 1)}`}
                  title={fact.status === 'current' ? '标记为已失效' : '恢复为当前有效'}
                  disabled={busy} onClick={() => toggleFactStatus(index)}>
                  {fact.status === 'current' ? '标记失效' : '恢复有效'}
                </button>
              </li>
            ))}
          </ul>
          : null}
        <input aria-label="新增一条实体事实" placeholder="新增一条核心事实（可选）" value={newFactText} disabled={busy}
          onChange={(event) => setNewFactText(event.currentTarget.value)} />
        <button type="button" className="text-button" aria-label="保存实体修改" title="保存实体修改"
          disabled={busy || editTitle.trim() === ''} onClick={saveEdit}>保存修改</button>
      </div>
      : <>
        {entity.summary !== null ? <p>{entity.summary}</p> : null}
        {facts.length > 0
          ? <ul className="kg-facts">
            {facts.map((fact, index) => (
              <li key={index} className={fact.status === 'superseded' ? 'kg-fact-superseded' : ''}>
                <span>{fact.text}</span>
                <em>{[fact.source, fact.at?.slice(0, 10), fact.status === 'superseded' ? '已被取代' : ''].filter(Boolean).join(' · ')}</em>
              </li>
            ))}
          </ul>
          : <p className="page-note">暂无事实记录。</p>}
      </>}
    <div className="kg-detail-section">
      <h4>{`关联节点 · ${String(related.length)}`}</h4>
      {related.length > 0
        ? <ul>{related.map((row) => <li key={row.edgeId}>
          {row.otherId !== undefined && onSelectNode !== undefined
            ? <button type="button" className="text-button" aria-label={`查看关联节点 ${row.other}`} title={`查看关联节点 ${row.other}`}
              onClick={() => onSelectNode(row.otherId!)}>{row.kind} → {row.other}</button>
            : <span>{row.kind} → {row.other}</span>}{' '}
          <button type="button" className="text-button" aria-label={`解除关系 ${row.kind} ${row.other}`} title={`解除关系 ${row.kind} ${row.other}`}
            disabled={busy} onClick={() => removeEdge(row.edgeId)}>解除关系</button>
        </li>)}</ul>
        : <p className="page-note">暂无关联关系。</p>}
    </div>
    {sources.length > 0
      ? <div className="kg-detail-section"><h4>来源</h4><ul>{sources.map((source) => <li key={source}>{source}</li>)}</ul></div>
      : null}
  </>
}
