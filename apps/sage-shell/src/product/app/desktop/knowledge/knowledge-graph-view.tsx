/** Figma S042 知识图谱 (E2E-08): interactive graph view inside 知识中心. Two node families —
 *  business entities (市场/竞品/法规/产品/渠道/任务, persisted stores with full CRUD) and expert
 *  nodes (53 builtin + custom, materialized at read). Edges: five business relations
 *  plus collaboration/handoff computed from flow runs and review reports. All rows
 *  come from `fetchKnowledgeGraph()` — nothing is fabricated in the view. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import { resolveExpertSealDomain, type ExpertSealDomainId } from '../../../experts/expert-seal-palette.js'
import {
  fetchKnowledgeGraph,
  postKnowledgeGraph,
  type DesktopGraphEntity,
  type DesktopGraphExpertNode,
  type DesktopKnowledgeGraph,
  type GraphEdgeKind,
  type GraphEntityType,
} from './graph-directory.js'
import { KnowledgeGraphDetailPanel } from './knowledge-graph-detail.js'

const TYPE_LABEL: Record<GraphEntityType, string> = {
  market: '市场', competitor: '竞品', regulation: '法规',
  product: '产品', channel: '渠道', matter: '任务',
}
const TYPE_DOMAIN: Record<GraphEntityType, ExpertSealDomainId> = {
  matter: 1, product: 2, regulation: 3,
  market: 4, competitor: 5, channel: 6,
}
const EDGE_LABEL: Record<GraphEdgeKind, string> = {
  'belongs-to': '属于', 'requires': '要求', 'plans-enter': '计划进入',
  channel: '渠道', 'references': '引用',
}
const COMPUTED_LABEL: Record<'collaborates' | 'handoff' | 'executed-collaborates' | 'executed-handoff', string> = {
  collaborates: '协作',
  handoff: '交接',
  'executed-collaborates': '运行协作',
  'executed-handoff': '运行交接',
}
const W = 980
const H = 560
const BUSINESS_CX = 330
const BUSINESS_CY = 280
const EXPERT_CX = 800
const EXPERT_CY = 280

type Selected =
  | { readonly family: 'business'; readonly entity: DesktopGraphEntity }
  | { readonly family: 'expert'; readonly node: DesktopGraphExpertNode }

interface PlacedNode {
  readonly id: string
  readonly label: string
  readonly sub: string
  readonly x: number
  readonly y: number
  readonly family: 'business' | 'expert'
  readonly type: GraphEntityType | 'expert'
  readonly domain: ExpertSealDomainId
  readonly status: 'current' | 'superseded'
}

/** Deterministic layout: business entities cluster by type on a ring around the left
 *  centre; expert nodes sit on a ring around the right centre. No physics, no random —
 *  the same projection always paints the same picture. */
function layout(graph: Extract<DesktopKnowledgeGraph, { state: 'read' }>, includeSuperseded: boolean): PlacedNode[] {
  const entities = graph.entities.filter((entity) => includeSuperseded || entity.status === 'current')
  const byType = new Map<GraphEntityType, DesktopGraphEntity[]>()
  for (const entity of entities) {
    const list = byType.get(entity.type) ?? []
    list.push(entity)
    byType.set(entity.type, list)
  }
  const types = [...byType.keys()].sort()
  const nodes: PlacedNode[] = []
  types.forEach((type, typeIndex) => {
    const cluster = byType.get(type) ?? []
    const angle = (typeIndex / Math.max(types.length, 1)) * Math.PI * 2 - Math.PI / 2
    const clusterX = BUSINESS_CX + Math.cos(angle) * 190
    const clusterY = BUSINESS_CY + Math.sin(angle) * 170
    cluster.forEach((entity, index) => {
      const inner = (index / Math.max(cluster.length, 1)) * Math.PI * 2
      const radius = cluster.length <= 1 ? 0 : 46
      nodes.push({
        id: entity.entityId, label: entity.title,
        sub: `${TYPE_LABEL[entity.type]}${entity.status === 'superseded' ? ' · 已被取代' : ''}`,
        x: clusterX + Math.cos(inner) * radius,
        y: clusterY + Math.sin(inner) * radius,
        family: 'business', type: entity.type, domain: TYPE_DOMAIN[entity.type], status: entity.status,
      })
    })
  })
  const totalExperts = graph.expertNodes.length
  const innerCount = totalExperts > 18 ? Math.min(18, Math.ceil(totalExperts * 0.35)) : totalExperts
  const outerCount = Math.max(0, totalExperts - innerCount)
  graph.expertNodes.forEach((node, index) => {
    const isInner = index < innerCount
    const ringIndex = isInner ? index : index - innerCount
    const ringTotal = isInner ? Math.max(innerCount, 1) : Math.max(outerCount, 1)
    const rx = totalExperts > 18 ? (isInner ? 115 : 215) : 200
    const ry = totalExperts > 18 ? (isInner ? 105 : 195) : 185
    const angle = (ringIndex / ringTotal) * Math.PI * 2 - Math.PI / 2
    nodes.push({
      id: node.nodeId, label: node.alias, sub: `${node.title}${node.origin === 'custom' ? ' · 自建' : ''}`,
      x: EXPERT_CX + Math.cos(angle) * rx,
      y: EXPERT_CY + Math.sin(angle) * ry,
      family: 'expert', type: 'expert', domain: resolveExpertSealDomain(node.expertId), status: 'current',
    })
  })
  return nodes
}

export function KnowledgeGraphView(): ReactNode {
  const [graph, setGraph] = useState<DesktopKnowledgeGraph | null>(null)
  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState<GraphEntityType | 'all'>('all')
  const [includeSuperseded, setIncludeSuperseded] = useState(false)
  const [selected, setSelected] = useState<Selected | null>(null)
  const [zoom, setZoom] = useState(1)
  const [creatingOpen, setCreatingOpen] = useState(false)
  const [newEntityType, setNewEntityType] = useState<GraphEntityType>('market')
  const [newEntityTitle, setNewEntityTitle] = useState('')
  const [newEntityFact, setNewEntityFact] = useState('')
  const [createBusy, setCreateBusy] = useState(false)
  const [createNotice, setCreateNotice] = useState<string | null>(null)
  const [edgeOpen, setEdgeOpen] = useState(false)
  const [edgeFromId, setEdgeFromId] = useState('')
  const [edgeToId, setEdgeToId] = useState('')
  const [edgeKind, setEdgeKind] = useState<GraphEdgeKind>('belongs-to')
  const [edgeBusy, setEdgeBusy] = useState(false)
  const [edgeNotice, setEdgeNotice] = useState<string | null>(null)
  const seq = useRef(0)

  const load = () => {
    const ticket = ++seq.current
    void fetchKnowledgeGraph().then((result) => { if (seq.current === ticket) setGraph(result) })
  }
  useEffect(load, [])

  const typeCounts = useMemo(() => {
    const counts = new Map<GraphEntityType, number>()
    if (graph?.state === 'read') {
      for (const entity of graph.entities) {
        if (!includeSuperseded && entity.status !== 'current') continue
        counts.set(entity.type, (counts.get(entity.type) ?? 0) + 1)
      }
    }
    return counts
  }, [graph, includeSuperseded])

  const visibleEntities = useMemo(() => {
    if (graph?.state !== 'read') return []
    const needle = query.trim().toLowerCase()
    return graph.entities.filter((entity) => {
      if (!includeSuperseded && entity.status !== 'current') return false
      if (typeFilter !== 'all' && entity.type !== typeFilter) return false
      if (needle === '') return true
      return entity.title.toLowerCase().includes(needle)
        || entity.summary?.toLowerCase().includes(needle) === true
        || entity.facts.some((fact) => fact.text.toLowerCase().includes(needle))
    })
  }, [graph, query, typeFilter, includeSuperseded])

  const placed = useMemo(
    () => graph?.state === 'read' ? layout(graph, includeSuperseded) : [],
    [graph, includeSuperseded],
  )
  const visibleIds = useMemo(() => new Set(visibleEntities.map((entity) => entity.entityId)), [visibleEntities])
  const businessEdges = useMemo(() => {
    if (graph?.state !== 'read') return []
    return graph.edges.filter((edge) => visibleIds.has(edge.fromId) && visibleIds.has(edge.toId))
  }, [graph, visibleIds])
  const expertCollab = useMemo(() => {
    if (graph?.state !== 'read') return []
    const ids = new Set(graph.expertNodes.map((node) => node.nodeId))
    return graph.collaborationEdges.filter((edge) => ids.has(edge.fromId) && ids.has(edge.toId))
  }, [graph])

  const nodeById = useMemo(() => new Map(placed.map((node) => [node.id, node])), [placed])
  const entityById = useMemo(() => {
    const map = new Map<string, DesktopGraphEntity>()
    if (graph?.state === 'read') for (const entity of graph.entities) map.set(entity.entityId, entity)
    return map
  }, [graph])

  const selectedDetail = useMemo(() => {
    if (selected === null || graph?.state !== 'read') return null
    if (selected.family === 'business') {
      const entity = entityById.get(selected.entity.entityId) ?? selected.entity
      // Facts render current-first so the newest source leads; superseded facts stay
      // visible under the validity toggle with their own marker — never silently dropped.
      const facts = [...entity.facts].sort((a, b) => (a.status === b.status ? 0 : a.status === 'current' ? -1 : 1))
      const related = graph.edges.filter((edge) => edge.fromId === entity.entityId || edge.toId === entity.entityId)
        .map((edge) => {
          const otherId = edge.fromId === entity.entityId ? edge.toId : edge.fromId
          const other = entityById.get(otherId)
          return { edgeId: edge.edgeId, otherId, kind: EDGE_LABEL[edge.kind], other: other?.title ?? otherId }
        })
      const sources = [...new Set(facts.map((fact) => fact.source).filter((s): s is string => s !== null))]
      return { kind: 'business' as const, entity, facts, related, sources }
    }
    const node = graph.expertNodes.find((candidate) => candidate.nodeId === selected.node.nodeId) ?? selected.node
    const links = expertCollab.filter((edge) => edge.fromId === node.nodeId || edge.toId === node.nodeId)
      .map((edge) => {
        const otherId = edge.fromId === node.nodeId ? edge.toId : edge.fromId
        const other = graph.expertNodes.find((candidate) => candidate.nodeId === otherId)
        return { otherId, kind: COMPUTED_LABEL[edge.kind], other: other?.alias ?? otherId, count: edge.count }
      })
    return { kind: 'expert' as const, node, links }
  }, [selected, graph, entityById, expertCollab])

  if (graph === null) {
    return <section className="knowledge-graph" aria-label="知识图谱"><p className="page-note" role="status">正在读取知识图谱…</p></section>
  }
  if (graph.state === 'unavailable') {
    return <section className="knowledge-graph" aria-label="知识图谱">
      <p className="page-note" role="alert" data-reason={graph.code}>知识图谱暂时读不出来。</p>
      <button type="button" className="text-button" aria-label="重试读取知识图谱" title="重试读取知识图谱" onClick={load}>重试</button>
    </section>
  }

  const pickNode = (node: PlacedNode) => {
    if (node.family === 'business') {
      const entity = entityById.get(node.id)
      if (entity !== undefined) setSelected({ family: 'business', entity })
    } else {
      const expert = graph.expertNodes.find((candidate) => candidate.nodeId === node.id)
      if (expert !== undefined) setSelected({ family: 'expert', node: expert })
    }
  }

  const total = graph.entities.filter((entity) => includeSuperseded || entity.status === 'current').length
    + graph.expertNodes.length
  const edgeTotal = businessEdges.length + expertCollab.length
  const viewW = Math.round(W / zoom)
  const viewH = Math.round(H / zoom)
  const viewX = Math.round((W - viewW) / 2)
  const viewY = Math.round((H - viewH) / 2)

  const selectedNodeId = selectedDetail === null
    ? ''
    : selectedDetail.kind === 'business'
      ? selectedDetail.entity.entityId
      : selectedDetail.node.nodeId
  const focusNodeById = (targetId: string) => {
    const entity = entityById.get(targetId)
    if (entity !== undefined) {
      setSelected({ family: 'business', entity })
      return
    }
    const expert = graph.expertNodes.find((candidate) => candidate.nodeId === targetId)
    if (expert !== undefined) setSelected({ family: 'expert', node: expert })
  }

  return <section className="knowledge-graph" aria-label="知识图谱">
    <div className="knowledge-graph-toolbar">
      <input aria-label="搜索实体" placeholder="搜索实体，如“WEEE”" value={query}
        onChange={(event) => setQuery(event.target.value)} />
      <span className="knowledge-graph-count">{total} 个实体</span>
      <button type="button" className="text-button" aria-label="缩小图谱" title="缩小图谱"
        disabled={zoom <= 0.75} onClick={() => setZoom((z) => Math.max(0.75, Math.round((z - 0.25) * 100) / 100))}>−</button>
      <button type="button" className="text-button" aria-label="重置图谱缩放" title="重置图谱缩放"
        onClick={() => setZoom(1)}>{`${String(Math.round(zoom * 100))}%`}</button>
      <button type="button" className="text-button" aria-label="放大图谱" title="放大图谱"
        disabled={zoom >= 1.75} onClick={() => setZoom((z) => Math.min(1.75, Math.round((z + 0.25) * 100) / 100))}>＋</button>
      <button type="button" className="text-button" aria-label="新增图谱实体" title="新增图谱实体"
        onClick={() => { setCreatingOpen((open) => !open); setCreateNotice(null) }}>{creatingOpen ? '取消新增' : '+ 新增实体'}</button>
      <button type="button" className="text-button" aria-label="新增图谱关系" title="新增图谱关系"
        disabled={graph.entities.length < 2}
        onClick={() => {
          const first = graph.entities[0]?.entityId ?? ''
          const second = graph.entities[1]?.entityId ?? ''
          setEdgeFromId((prev) => prev || first)
          setEdgeToId((prev) => prev || second)
          setEdgeNotice(null)
          setEdgeOpen((open) => !open)
        }}>{edgeOpen ? '取消关系' : '+ 关联关系'}</button>
      <button type="button" className="text-button" aria-label="刷新图谱" title="刷新图谱" onClick={load}>刷新</button>
    </div>
    {creatingOpen
      ? <div className="knowledge-graph-filters" role="region" aria-label="新增图谱实体表单">
        <select aria-label="新增实体类型" value={newEntityType} disabled={createBusy}
          onChange={(event) => setNewEntityType(event.currentTarget.value as GraphEntityType)}>
          {(Object.keys(TYPE_LABEL) as GraphEntityType[]).map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
        </select>
        <input aria-label="新增实体名称" placeholder="实体名称（如：德国站 WEEE）" value={newEntityTitle} disabled={createBusy}
          onChange={(event) => setNewEntityTitle(event.currentTarget.value)} />
        <input aria-label="新增实体事实" placeholder="可选：核心事实描述" value={newEntityFact} disabled={createBusy}
          onChange={(event) => setNewEntityFact(event.currentTarget.value)} />
        <button type="button" className="text-button" aria-label="保存图谱实体" title="保存图谱实体"
          disabled={createBusy || newEntityTitle.trim() === ''}
          onClick={() => {
            setCreateBusy(true)
            setCreateNotice(null)
            const facts = newEntityFact.trim() === '' ? [] : [{ text: newEntityFact.trim(), status: 'current' }]
            void postKnowledgeGraph({
              action: 'entity-create',
              type: newEntityType,
              title: newEntityTitle.trim(),
              facts,
            }).then((res) => {
              setCreateBusy(false)
              if (res.state === 'saved') {
                setNewEntityTitle('')
                setNewEntityFact('')
                setCreatingOpen(false)
                load()
              } else {
                setCreateNotice(res.message ?? '新增实体未完成。')
              }
            })
          }}>保存实体</button>
        {createNotice !== null ? <span className="page-note" role="status">{createNotice}</span> : null}
      </div>
      : null}
    {edgeOpen
      ? <div className="knowledge-graph-filters" role="region" aria-label="新增图谱关系表单">
        <select aria-label="关系起点实体" value={edgeFromId} disabled={edgeBusy}
          onChange={(event) => setEdgeFromId(event.currentTarget.value)}>
          <option value="">选择起点实体</option>
          {graph.entities.map((entity) => <option key={entity.entityId} value={entity.entityId}>{entity.title}</option>)}
        </select>
        <select aria-label="关系类型" value={edgeKind} disabled={edgeBusy}
          onChange={(event) => setEdgeKind(event.currentTarget.value as GraphEdgeKind)}>
          {(Object.keys(EDGE_LABEL) as GraphEdgeKind[]).map((kind) => <option key={kind} value={kind}>{EDGE_LABEL[kind]}</option>)}
        </select>
        <select aria-label="关系终点实体" value={edgeToId} disabled={edgeBusy}
          onChange={(event) => setEdgeToId(event.currentTarget.value)}>
          <option value="">选择终点实体</option>
          {graph.entities.map((entity) => <option key={entity.entityId} value={entity.entityId}>{entity.title}</option>)}
        </select>
        <button type="button" className="text-button" aria-label="保存图谱关系" title="保存图谱关系"
          disabled={edgeBusy || edgeFromId === '' || edgeToId === ''}
          onClick={() => {
            setEdgeBusy(true)
            setEdgeNotice(null)
            void postKnowledgeGraph({
              action: 'edge-create',
              fromId: edgeFromId,
              toId: edgeToId,
              edgeKind,
            }).then((res) => {
              setEdgeBusy(false)
              if (res.state === 'saved') {
                setEdgeOpen(false)
                load()
              } else {
                setEdgeNotice(res.message ?? '新增关系未完成。')
              }
            })
          }}>保存关系</button>
        {edgeNotice !== null ? <span className="page-note" role="status">{edgeNotice}</span> : null}
      </div>
      : null}
    <div className="knowledge-graph-filters" role="group" aria-label="实体类型筛选">
      <button type="button" aria-pressed={typeFilter === 'all'} className={typeFilter === 'all' ? 'active' : ''}
        onClick={() => setTypeFilter('all')}>全部 {total}</button>
      {(Object.keys(TYPE_LABEL) as GraphEntityType[]).map((type) => (
        <button key={type} type="button" aria-pressed={typeFilter === type}
          className={typeFilter === type ? 'active' : ''} onClick={() => setTypeFilter(typeFilter === type ? 'all' : type)}>
          {TYPE_LABEL[type]} {typeCounts.get(type) ?? 0}
        </button>
      ))}
      <button type="button" aria-pressed={includeSuperseded} className={includeSuperseded ? 'active' : ''}
        onClick={() => setIncludeSuperseded((value) => !value)}>包含已被取代的事实</button>
    </div>
    <div className="knowledge-graph-legend" aria-label="图谱矿物色图例">
      {(Object.keys(TYPE_LABEL) as GraphEntityType[]).map((type) => (
        <span key={type} className="knowledge-graph-legend-item">
          <span className="knowledge-graph-legend-dot" data-seal-domain={String(TYPE_DOMAIN[type])} aria-hidden="true" />
          <span>{TYPE_LABEL[type]}</span>
        </span>
      ))}
    </div>
    <div className="knowledge-graph-body">
      <div className="knowledge-graph-canvas">
        <svg viewBox={`${String(viewX)} ${String(viewY)} ${String(viewW)} ${String(viewH)}`} role="img" aria-label={`知识图谱：${total} 个实体，${edgeTotal} 条关系`}>
          <text x={BUSINESS_CX} y={28} className="kg-canvas-kicker" textAnchor="middle">业务实体</text>
          <text x={EXPERT_CX} y={28} className="kg-canvas-kicker" textAnchor="middle">专家协作网络</text>
          {businessEdges.map((edge) => {
            const from = nodeById.get(edge.fromId)
            const to = nodeById.get(edge.toId)
            if (from === undefined || to === undefined) return null
            const mx = (from.x + to.x) / 2
            const my = (from.y + to.y) / 2
            return <g key={edge.edgeId}>
              <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} className="kg-edge kg-edge-business" />
              <text x={mx} y={my - 4} className="kg-edge-label" textAnchor="middle">{EDGE_LABEL[edge.kind]}</text>
            </g>
          })}
          {expertCollab.map((edge) => {
            const from = nodeById.get(edge.fromId)
            const to = nodeById.get(edge.toId)
            if (from === undefined || to === undefined) return null
            const isHandoff = edge.kind === 'handoff' || edge.kind === 'executed-handoff'
            return <line key={`${edge.fromId}-${edge.toId}-${edge.kind}`}
              x1={from.x} y1={from.y} x2={to.x} y2={to.y}
              className={isHandoff ? 'kg-edge kg-edge-handoff' : 'kg-edge kg-edge-collab'} />
          })}
          {placed.filter((node) => node.family === 'business' ? visibleIds.has(node.id) : true).map((node) => {
            const isSelected = selected?.family === node.family && (selected.family === 'business' ? selected.entity.entityId === node.id : selected.node.nodeId === node.id)
            const nodeW = node.family === 'expert' ? 54 : 76
            const nodeH = node.family === 'expert' ? 28 : 34
            return <g key={node.id} className="kg-node" role="button" tabIndex={0}
              aria-pressed={isSelected}
              data-node-id={node.id}
              data-seal-domain={String(node.domain)}
              aria-label={`${node.label}（${node.sub}）`}
              onClick={() => pickNode(node)}
              onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); pickNode(node) } }}>
              {isSelected
                ? <rect x={node.x - nodeW / 2 - 4} y={node.y - nodeH / 2 - 4} width={nodeW + 8} height={nodeH + 8} rx={11} ry={11} className="kg-node-ring" />
                : null}
              <rect x={node.x - nodeW / 2} y={node.y - nodeH / 2} width={nodeW} height={nodeH} rx={8} ry={8}
                data-seal-domain={String(node.domain)}
                className={`kg-node-circle${node.status === 'superseded' ? ' kg-node-superseded' : ''}${isSelected ? ' kg-node-selected' : ''}`} />
              <text x={node.x} y={node.y + 4} data-seal-domain={String(node.domain)} className="kg-node-label" textAnchor="middle">
                {node.family === 'expert' ? node.label.slice(0, 2) : node.label.slice(0, 4)}
              </text>
              <text x={node.x} y={node.y + (node.family === 'expert' ? 26 : 30)} className="kg-node-sub" textAnchor="middle">{node.label.length > 8 ? `${node.label.slice(0, 8)}…` : node.label}</text>
            </g>
          })}
        </svg>
      </div>
      <aside className="knowledge-graph-detail" aria-label="实体详情" data-selected-node-id={selectedNodeId}>
        {selectedDetail === null
          ? <p className="page-note">选择一个实体查看事实、来源与关联任务。</p>
          : selectedDetail.kind === 'business'
            ? <KnowledgeGraphDetailPanel
              key={selectedDetail.entity.entityId}
              entity={selectedDetail.entity}
              facts={selectedDetail.facts}
              related={selectedDetail.related}
              sources={selectedDetail.sources}
              onReload={load}
              onDeleted={() => setSelected(null)}
              onSelectNode={focusNodeById}
              onStartAddEdge={(fromId) => {
                setEdgeFromId(fromId)
                const other = graph.entities.find((item) => item.entityId !== fromId)?.entityId ?? ''
                setEdgeToId(other)
                setEdgeNotice(null)
                setEdgeOpen(true)
              }} />
            : <>
              <h3>{selectedDetail.node.alias}</h3>
              <p className="kg-detail-meta">{selectedDetail.node.title} · {selectedDetail.node.origin === 'builtin' ? '内置专家' : '自建专家'}</p>
              <p className="page-note">专家节点由注册表与自建目录物化；协作关系按 flow runs 与审核报告在 90 天窗口内读时计算。</p>
              <div className="kg-detail-section">
                <h4>{`关联节点 · ${String(selectedDetail.links.length)}`}</h4>
                {selectedDetail.links.length > 0
                  ? <ul>{selectedDetail.links.map((row, index) => <li key={index}>
                    <button type="button" className="text-button" aria-label={`查看关联节点 ${row.other}`} title={`查看关联节点 ${row.other}`}
                      onClick={() => focusNodeById(row.otherId)}>
                      {row.kind} → {row.other}{row.count > 1 ? `（${row.count} 次）` : ''}
                    </button>
                  </li>)}</ul>
                  : <p className="page-note">90 天内暂无协作记录。</p>}
              </div>
            </>}
      </aside>
    </div>
  </section>
}
