/**
 * Local knowledge-graph domain (Figma S042 知识图谱 / S029 协作网络).
 *
 * Two Sage-owned JSON files under the data root hold the BUSINESS entity family only:
 *
 *   $SAGE_ROOT/knowledge/graph-entities.json  (0600)
 *   $SAGE_ROOT/knowledge/graph-edges.json     (0600)
 *
 * Business entities carry the Figma legend types (市场/竞品/法规/产品/渠道/任务) and
 * their facts with sources and validity; edges carry the five business relations
 * (属于/要求/计划进入/渠道/引用). The EXPERT family is never persisted here — expert
 * identity already lives in `expert-registry.generated.ts` (builtin AGT-*) and
 * `experts/custom-experts.json` (USR-*); duplicating it would fork the fact. Likewise
 * expert collaboration edges are computed at read time from `matters/flow-runs.json`
 * (ownerExpertIds + handoffContract order) and `matters/review-reports.json`
 * (expertIds co-participation) inside a 90-day window — same read-time rule the
 * approved plan sets for S029.
 *
 * An absent file is an honest empty read. A malformed file is `unavailable`, never an
 * empty list — same contract as the review and expert-directory stores.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { EXPERT_REGISTRY } from '../../product/expert-registry.generated.js'
import type { GraphComputedEdgeKind, GraphEdgeKind, GraphEntityFactDraft, GraphEntityStatus, GraphEntityType, GraphWriteRequest } from '../../appservice/contracts.js'

export type { GraphComputedEdgeKind, GraphEdgeKind, GraphEntityStatus, GraphEntityType } from '../../appservice/contracts.js'
import { readExpertDirectory } from '../extensions/expert-directory-store.js'
import { readReviewStore } from '../matter/review-store.js'
import type { MatterFlowRunRecord } from '../commerce/qoder-domain-stores.js'
import { mintId, readEnvelope, writeEnvelope } from '../../persistence/atomic-json-store.js'
import { isRecord } from '../../base/record.js'
import { isIso } from '../../base/time.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import { deriveDynamicRuntimeKnowledgeGraph } from './graph-runtime-derivation.js'

export const GRAPH_ENTITIES_SCHEMA = 'sage.graph.entities.v1'
export const GRAPH_EDGES_SCHEMA = 'sage.graph.edges.v1'

export interface GraphFactRecord {
  readonly text: string
  readonly source: string | null
  readonly at: string | null
  readonly status: GraphEntityStatus
}

export interface GraphEntityRecord {
  readonly entityId: string
  readonly type: GraphEntityType
  readonly title: string
  readonly summary: string | null
  readonly status: GraphEntityStatus
  readonly facts: readonly GraphFactRecord[]
  readonly createdAt: string
  readonly updatedAt: string
}

export interface GraphEdgeRecord {
  readonly edgeId: string
  readonly fromId: string
  readonly toId: string
  readonly kind: GraphEdgeKind
  readonly createdAt: string
}

export interface GraphExpertNode {
  readonly nodeId: string
  readonly family: 'expert'
  readonly expertId: string
  readonly alias: string
  readonly title: string
  readonly origin: 'builtin' | 'custom'
}

export interface GraphComputedEdge {
  readonly fromId: string
  readonly toId: string
  readonly kind: GraphComputedEdgeKind
  readonly count: number
  readonly lastSeenAt: string
  readonly sources: readonly string[]
}

export type GraphNodeView =
  | ({ readonly nodeId: string; readonly family: 'business' } & Omit<GraphEntityRecord, 'entityId'> & { readonly entityId: string })
  | GraphExpertNode

export interface KnowledgeGraphProjection {
  readonly entities: readonly GraphEntityRecord[]
  readonly edges: readonly GraphEdgeRecord[]
  readonly expertNodes: readonly GraphExpertNode[]
  readonly collaborationEdges: readonly GraphComputedEdge[]
  readonly capturedAt: string
}

export type GraphStoreRead =
  | ({ readonly state: 'read'; readonly capturedAt: string } & { readonly entities: readonly GraphEntityRecord[]; readonly edges: readonly GraphEdgeRecord[] })
  | { readonly state: 'unavailable' }

export type GraphWriteOutcome =
  | { readonly state: 'saved'; readonly entity: 'entity' | 'edge'; readonly id: string; readonly savedAt: string }
  | { readonly state: 'rejected'; readonly code: string; readonly message: string }
  | { readonly state: 'unavailable' }

export function graphEntitiesPath(root: string): string {
  return join(root, DATA_FILES.knowledgeGraphEntities)
}

export function graphEdgesPath(root: string): string {
  return join(root, DATA_FILES.knowledgeGraphEdges)
}

const boundedText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= max

const SAFE_ENTITY_ID = /^GENT-[A-Za-z0-9]{8}$/u
const SAFE_EDGE_ID = /^GEDG-[A-Za-z0-9]{8}$/u
const ENTITY_TYPES: readonly GraphEntityType[] = ['market', 'competitor', 'regulation', 'product', 'channel', 'matter']
const ENTITY_STATUSES: readonly GraphEntityStatus[] = ['current', 'superseded']
const EDGE_KINDS: readonly GraphEdgeKind[] = ['belongs-to', 'requires', 'plans-enter', 'channel', 'references']
const MAX_ENTITIES = 500
const MAX_EDGES = 2000
const MAX_FACTS = 50
const COLLABORATION_WINDOW_MS = 90 * 24 * 60 * 60 * 1000

function parseFact(value: unknown): GraphFactRecord | null {
  if (!isRecord(value)) return null
  const { text, source, at, status } = value
  if (!boundedText(text, 500)) return null
  if (!(source === null || (typeof source === 'string' && source.length <= 200))) return null
  if (!(at === null || isIso(at))) return null
  if (typeof status !== 'string' || !ENTITY_STATUSES.includes(status as GraphEntityStatus)) return null
  return { text, source: source as string | null, at: at as string | null, status: status as GraphEntityStatus }
}

function parseEntity(value: unknown): GraphEntityRecord | null {
  if (!isRecord(value)) return null
  const { entityId, type, title, summary, status, facts, createdAt, updatedAt } = value
  if (typeof entityId !== 'string' || !SAFE_ENTITY_ID.test(entityId)) return null
  if (typeof type !== 'string' || !ENTITY_TYPES.includes(type as GraphEntityType)) return null
  if (!boundedText(title, 120)) return null
  if (!(summary === null || (typeof summary === 'string' && summary.length <= 500))) return null
  if (typeof status !== 'string' || !ENTITY_STATUSES.includes(status as GraphEntityStatus)) return null
  if (!Array.isArray(facts) || facts.length > MAX_FACTS) return null
  const parsedFacts: GraphFactRecord[] = []
  for (const fact of facts) {
    const parsed = parseFact(fact)
    if (parsed === null) return null
    parsedFacts.push(parsed)
  }
  if (!isIso(createdAt) || !isIso(updatedAt)) return null
  return {
    entityId, type: type as GraphEntityType, title,
    summary: summary as string | null, status: status as GraphEntityStatus,
    facts: parsedFacts, createdAt, updatedAt,
  }
}

function parseEdge(value: unknown): GraphEdgeRecord | null {
  if (!isRecord(value)) return null
  const { edgeId, fromId, toId, kind, createdAt } = value
  if (typeof edgeId !== 'string' || !SAFE_EDGE_ID.test(edgeId)) return null
  if (typeof fromId !== 'string' || !SAFE_ENTITY_ID.test(fromId)) return null
  if (typeof toId !== 'string' || !SAFE_ENTITY_ID.test(toId)) return null
  if (fromId === toId) return null
  if (typeof kind !== 'string' || !EDGE_KINDS.includes(kind as GraphEdgeKind)) return null
  if (!isIso(createdAt)) return null
  return { edgeId, fromId, toId, kind: kind as GraphEdgeKind, createdAt }
}

export function readGraphEntitiesOnly(root: string): readonly GraphEntityRecord[] | null {
  const entities = readEnvelope(graphEntitiesPath(root), GRAPH_ENTITIES_SCHEMA, parseEntity)
  if (entities === 'invalid') return null
  return entities === 'absent' ? [] : entities
}

export function readGraphStore(root: string): GraphStoreRead {
  const entities = readEnvelope(graphEntitiesPath(root), GRAPH_ENTITIES_SCHEMA, parseEntity)
  const edges = readEnvelope(graphEdgesPath(root), GRAPH_EDGES_SCHEMA, parseEdge)
  if (entities === 'invalid' || edges === 'invalid') return { state: 'unavailable' }
  return {
    state: 'read',
    entities: entities === 'absent' ? [] : entities,
    edges: edges === 'absent' ? [] : edges,
    capturedAt: new Date().toISOString(),
  }
}

const reject = (code: string, message: string): GraphWriteOutcome => ({ state: 'rejected', code, message })

/** Wire drafts carry optional fact fields; the store record requires all three plus status. */
function normalizeFactDraft(draft: GraphEntityFactDraft): GraphFactRecord {
  return {
    text: draft.text,
    source: draft.source ?? null,
    at: draft.at ?? null,
    status: draft.status ?? 'current',
  }
}

export function mutateGraphStore(root: string, request: GraphWriteRequest): GraphWriteOutcome {
  const current = readGraphStore(root)
  if (current.state !== 'read') return { state: 'unavailable' }
  const now = new Date().toISOString()
  const entityIds = new Set(current.entities.map((entity) => entity.entityId))
  const edgeIds = new Set(current.edges.map((edge) => edge.edgeId))
  const entityById = new Map(current.entities.map((entity) => [entity.entityId, entity]))

  const persistEntities = (entities: readonly GraphEntityRecord[]): GraphWriteOutcome | null => {
    if (entities.length > MAX_ENTITIES) return reject('graph-capacity-exceeded', '图谱实体或边数量超出上限。')
    if (!writeEnvelope(graphEntitiesPath(root), GRAPH_ENTITIES_SCHEMA, entities)) return { state: 'unavailable' }
    return null
  }
  const persistEdges = (edges: readonly GraphEdgeRecord[]): GraphWriteOutcome | null => {
    if (edges.length > MAX_EDGES) return reject('graph-capacity-exceeded', '图谱实体或边数量超出上限。')
    if (!writeEnvelope(graphEdgesPath(root), GRAPH_EDGES_SCHEMA, edges)) return { state: 'unavailable' }
    return null
  }

  switch (request.kind) {
    case 'entity-create': {
      if (entityIds.size >= MAX_ENTITIES) return reject('graph-capacity-exceeded', '图谱实体数量超出上限。')
      const entityId = mintId('GENT', entityIds)
      const entity: GraphEntityRecord = {
        entityId,
        type: request.type,
        title: request.title.trim(),
        summary: request.summary ?? null,
        status: request.status ?? 'current',
        facts: (request.facts ?? []).map(normalizeFactDraft),
        createdAt: now,
        updatedAt: now,
      }
      const failure = persistEntities([...current.entities, entity])
      return failure ?? { state: 'saved', entity: 'entity', id: entityId, savedAt: now }
    }
    case 'entity-update': {
      const target = entityById.get(request.entityId)
      if (target === undefined) return reject('entity-not-found', '图谱实体不存在。')
      const updated: GraphEntityRecord = {
        ...target,
        ...(request.title === undefined ? {} : { title: request.title.trim() }),
        ...(request.summary === undefined ? {} : { summary: request.summary }),
        ...(request.status === undefined ? {} : { status: request.status }),
        ...(request.facts === undefined ? {} : { facts: request.facts.map(normalizeFactDraft) }),
        updatedAt: now,
      }
      const failure = persistEntities(current.entities.map((entity) => entity.entityId === request.entityId ? updated : entity))
      return failure ?? { state: 'saved', entity: 'entity', id: request.entityId, savedAt: now }
    }
    case 'entity-remove': {
      if (!entityIds.has(request.entityId)) return reject('entity-not-found', '图谱实体不存在。')
      if (current.edges.some((edge) => edge.fromId === request.entityId || edge.toId === request.entityId)) {
        return reject('entity-in-use', '该实体仍被关系引用，请先删除相关边。')
      }
      const failure = persistEntities(current.entities.filter((entity) => entity.entityId !== request.entityId))
      return failure ?? { state: 'saved', entity: 'entity', id: request.entityId, savedAt: now }
    }
    case 'edge-create': {
      if (edgeIds.size >= MAX_EDGES) return reject('graph-capacity-exceeded', '图谱边数量超出上限。')
      if (!entityIds.has(request.fromId) || !entityIds.has(request.toId)) {
        return reject('edge-endpoint-unknown', '边的两端必须是已存在的业务实体。')
      }
      if (current.edges.some((edge) => edge.fromId === request.fromId && edge.toId === request.toId && edge.kind === request.edgeKind)) {
        return reject('edge-duplicate', '相同的关系已存在。')
      }
      const edgeId = mintId('GEDG', edgeIds)
      const edge: GraphEdgeRecord = { edgeId, fromId: request.fromId, toId: request.toId, kind: request.edgeKind, createdAt: now }
      const failure = persistEdges([...current.edges, edge])
      return failure ?? { state: 'saved', entity: 'edge', id: edgeId, savedAt: now }
    }
    case 'edge-remove': {
      if (!edgeIds.has(request.edgeId)) return reject('edge-not-found', '图谱关系不存在。')
      const failure = persistEdges(current.edges.filter((edge) => edge.edgeId !== request.edgeId))
      return failure ?? { state: 'saved', entity: 'edge', id: request.edgeId, savedAt: now }
    }
  }
}

function readFlowRuns(root: string): readonly MatterFlowRunRecord[] {
  const filePath = join(root, DATA_FILES.mattersFlowRuns)
  if (!existsSync(filePath)) return []
  try {
    const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'))
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item): item is MatterFlowRunRecord =>
      isRecord(item) && typeof item.runId === 'string' && Array.isArray(item.ownerExpertIds)
      && item.ownerExpertIds.every((id) => typeof id === 'string')
      && typeof item.handoffContract === 'string' && typeof item.recordedAt === 'string')
  } catch {
    return []
  }
}

interface StoredPlaybookRunStep {
  readonly ordinal: number
  readonly expertRef: string | null
  readonly status: string
  readonly endedAt: string | null
  readonly dependsOn?: readonly number[]
}

interface StoredPlaybookRun {
  readonly runRef: string
  readonly startedAt: string
  readonly steps: readonly StoredPlaybookRunStep[]
}

function readPlaybookRuns(root: string): readonly StoredPlaybookRun[] {
  const filePath = join(root, DATA_FILES.playbooksRuns)
  if (!existsSync(filePath)) return []
  try {
    const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'))
    if (!Array.isArray(parsed)) return []
    const out: StoredPlaybookRun[] = []
    for (const item of parsed) {
      if (!isRecord(item) || typeof item.runRef !== 'string' || typeof item.startedAt !== 'string') continue
      if (!Array.isArray(item.steps)) continue
      const steps: StoredPlaybookRunStep[] = []
      for (const st of item.steps) {
        if (!isRecord(st) || typeof st.ordinal !== 'number' || typeof st.status !== 'string') continue
        const dependsOn = Array.isArray(st.dependsOn) && st.dependsOn.every((d) => typeof d === 'number' && Number.isSafeInteger(d) && d >= 1)
          ? (st.dependsOn as number[])
          : undefined
        steps.push({
          ordinal: st.ordinal,
          expertRef: typeof st.expertRef === 'string' ? st.expertRef : null,
          status: st.status,
          endedAt: typeof st.endedAt === 'string' ? st.endedAt : null,
          ...(dependsOn === undefined ? {} : { dependsOn }),
        })
      }
      out.push({ runRef: item.runRef, startedAt: item.startedAt, steps })
    }
    return out
  } catch {
    return []
  }
}

/** The handoff contract reads "AGT-015(…) -> AGT-019(…) -> AGT-044(…)"; consecutive ids
 *  become directed handoff edges. Anything unparseable contributes nothing. */
function handoffPairs(contract: string): readonly (readonly [string, string])[] {
  const ids = [...contract.matchAll(/(AGT|USR)-[A-Za-z0-9-]+/gu)].map((match) => match[0])
  const pairs: [string, string][] = []
  for (let index = 1; index < ids.length; index += 1) pairs.push([ids[index - 1]!, ids[index]!])
  return pairs
}

/**
 * The merged read the `/.sage/knowledge/graph` route serves: business entities and edges
 * from the two stores, expert nodes materialized from the registry plus the custom
 * directory, and collaboration edges computed from flow runs and review reports inside
 * the 90-day window. A corrupt business store degrades the whole read to unavailable —
 * the projection never silently drops half the graph.
 */
export function readKnowledgeGraphProjection(root: string): KnowledgeGraphProjection | { readonly state: 'unavailable' } {
  const store = readGraphStore(root)
  if (store.state !== 'read') return { state: 'unavailable' }

  const now = Date.now()
  const inWindow = (iso: string | null | undefined): boolean => {
    if (iso === undefined || iso === null) return false
    const at = Date.parse(iso)
    return !Number.isNaN(at) && now - at <= COLLABORATION_WINDOW_MS
  }

  const expertNodes: GraphExpertNode[] = EXPERT_REGISTRY.experts.map((expert) => ({
    nodeId: `expert:${expert.id}`, family: 'expert' as const,
    expertId: expert.id, alias: expert.alias, title: expert.title, origin: 'builtin' as const,
  }))
  const custom = readExpertDirectory(root)
  if (custom.state === 'read') {
    for (const expert of custom.experts) {
      expertNodes.push({
        nodeId: `expert:${expert.expertId}`, family: 'expert',
        expertId: expert.expertId, alias: expert.name, title: expert.role, origin: 'custom',
      })
    }
  }

  const expertIdSet = new Set(expertNodes.map((node) => node.expertId))
  const expertById = new Map(expertNodes.map((node) => [node.expertId, node]))
  const nowIso = new Date(now).toISOString()
  const derivedGraph = deriveDynamicRuntimeKnowledgeGraph(root, store.entities, store.edges, expertById, nowIso)

  const collaborations = new Map<string, { count: number, lastSeenAt: string, sources: Set<string> }>()
  const bump = (from: string, to: string, at: string, source: string) => {
    const key = `${from}|${to}`
    const existing = collaborations.get(key)
    if (existing === undefined) {
      collaborations.set(key, { count: 1, lastSeenAt: at, sources: new Set([source]) })
    } else {
      existing.count += 1
      if (at > existing.lastSeenAt) existing.lastSeenAt = at
      existing.sources.add(source)
    }
  }
  const handoffs = new Map<string, { count: number, lastSeenAt: string }>()
  const bumpHandoff = (from: string, to: string, at: string) => {
    const key = `${from}|${to}`
    const existing = handoffs.get(key)
    if (existing === undefined) handoffs.set(key, { count: 1, lastSeenAt: at })
    else {
      existing.count += 1
      if (at > existing.lastSeenAt) existing.lastSeenAt = at
    }
  }

  for (const run of readFlowRuns(root)) {
    if (!inWindow(run.recordedAt)) continue
    const owners = run.ownerExpertIds.filter((id) => expertIdSet.has(id))
    for (let i = 0; i < owners.length; i += 1) {
      for (let j = i + 1; j < owners.length; j += 1) {
        bump(owners[i]!, owners[j]!, run.recordedAt, 'flow-run')
        bump(owners[j]!, owners[i]!, run.recordedAt, 'flow-run')
      }
    }
    for (const [from, to] of handoffPairs(run.handoffContract)) {
      if (expertIdSet.has(from) && expertIdSet.has(to)) {
        bumpHandoff(from, to, run.recordedAt)
      }
    }
  }

  const reviews = readReviewStore(root)
  if (reviews.state === 'read') {
    for (const report of reviews.reports) {
      if (!inWindow(report.createdAt)) continue
      const experts = report.expertIds.filter((id) => expertIdSet.has(id))
      for (let i = 0; i < experts.length; i += 1) {
        for (let j = i + 1; j < experts.length; j += 1) {
          bump(experts[i]!, experts[j]!, report.createdAt, 'review-report')
          bump(experts[j]!, experts[i]!, report.createdAt, 'review-report')
        }
      }
    }
  }

  for (const pair of derivedGraph.coCitedExpertPairs) {
    if (inWindow(pair.at) && expertIdSet.has(pair.from) && expertIdSet.has(pair.to)) {
      bump(pair.from, pair.to, pair.at, pair.source)
    }
  }

  const collaborationEdges: GraphComputedEdge[] = []
  for (const [key, value] of collaborations) {
    const [fromId, toId] = key.split('|') as [string, string]
    collaborationEdges.push({
      fromId: `expert:${fromId}`, toId: `expert:${toId}`, kind: 'collaborates',
      count: value.count, lastSeenAt: value.lastSeenAt, sources: [...value.sources].sort(),
    })
  }
  for (const [key, value] of handoffs) {
    const [fromId, toId] = key.split('|') as [string, string]
    collaborationEdges.push({
      fromId: `expert:${fromId}`, toId: `expert:${toId}`, kind: 'handoff',
      count: value.count, lastSeenAt: value.lastSeenAt, sources: ['flow-run'],
    })
  }

  // ADR-0493 D4: runtime execution edges are computed only from steps that actually succeeded,
  // and keep distinct edge kinds ('executed-collaborates' / 'executed-handoff') so unrun or
  // declared steps never masquerade as runtime collaboration.
  const execCollabs = new Map<string, { count: number, lastSeenAt: string }>()
  const execHandoffs = new Map<string, { count: number, lastSeenAt: string }>()
  const bumpExec = (map: Map<string, { count: number, lastSeenAt: string }>, from: string, to: string, at: string) => {
    const key = `${from}|${to}`
    const existing = map.get(key)
    if (existing === undefined) map.set(key, { count: 1, lastSeenAt: at })
    else {
      existing.count += 1
      if (at > existing.lastSeenAt) existing.lastSeenAt = at
    }
  }
  for (const run of readPlaybookRuns(root)) {
    if (!inWindow(run.startedAt)) continue
    const byOrdinal = new Map(run.steps.map((st) => [st.ordinal, st]))
    const succeededSteps = [...run.steps]
      .filter((st) => st.status === 'succeeded' && st.expertRef !== null && expertIdSet.has(st.expertRef))
      .sort((a, b) => a.ordinal - b.ordinal)
    const uniqueExperts = [...new Set(succeededSteps.map((st) => st.expertRef!))]
    for (let i = 0; i < uniqueExperts.length; i += 1) {
      for (let j = i + 1; j < uniqueExperts.length; j += 1) {
        bumpExec(execCollabs, uniqueExperts[i]!, uniqueExperts[j]!, run.startedAt)
        bumpExec(execCollabs, uniqueExperts[j]!, uniqueExperts[i]!, run.startedAt)
      }
    }
    for (const curr of succeededSteps) {
      const depOrdinals = curr.dependsOn !== undefined ? curr.dependsOn : (curr.ordinal > 1 ? [curr.ordinal - 1] : [])
      for (const depOrd of depOrdinals) {
        const prev = byOrdinal.get(depOrd)
        if (prev !== undefined && prev.status === 'succeeded' && prev.expertRef !== null
          && expertIdSet.has(prev.expertRef) && prev.expertRef !== curr.expertRef) {
          bumpExec(execHandoffs, prev.expertRef, curr.expertRef!, curr.endedAt ?? run.startedAt)
        }
      }
    }
  }
  for (const [key, value] of execCollabs) {
    const [fromId, toId] = key.split('|') as [string, string]
    collaborationEdges.push({
      fromId: `expert:${fromId}`, toId: `expert:${toId}`, kind: 'executed-collaborates',
      count: value.count, lastSeenAt: value.lastSeenAt, sources: ['playbook-run'],
    })
  }
  for (const [key, value] of execHandoffs) {
    const [fromId, toId] = key.split('|') as [string, string]
    collaborationEdges.push({
      fromId: `expert:${fromId}`, toId: `expert:${toId}`, kind: 'executed-handoff',
      count: value.count, lastSeenAt: value.lastSeenAt, sources: ['playbook-run'],
    })
  }

  return {
    entities: derivedGraph.entities,
    edges: derivedGraph.edges,
    expertNodes,
    collaborationEdges,
    capturedAt: nowIso,
  }
}

interface ExtractedSignal {
  readonly type: GraphEntityType
  readonly title: string
  readonly summary: string
}

const MARKET_PATTERNS: readonly { readonly re: RegExp; readonly title: string }[] = [
  { re: /美国站|美区|Amazon\s*US|US站/iu, title: '美国站' },
  { re: /德国站|德区|Amazon\s*DE|DE站/iu, title: '德国站' },
  { re: /英国站|英区|Amazon\s*UK|UK站/iu, title: '英国站' },
  { re: /日本站|日区|Amazon\s*JP|JP站/iu, title: '日本站' },
  { re: /欧洲站|欧盟|EU站/iu, title: '欧洲站' },
]

const REGULATION_PATTERNS: readonly { readonly re: RegExp; readonly title: string }[] = [
  { re: /\bFDA\b/iu, title: 'FDA 合规' },
  { re: /\bCE(?:\s*认证)?\b/u, title: 'CE 认证' },
  { re: /\bCPC(?:\s*认证)?\b/iu, title: 'CPC 儿童产品认证' },
  { re: /\bLUCID\b|德国包装法/iu, title: 'LUCID 包装法' },
  { re: /\bEPR\b/iu, title: 'EPR 生产者责任延伸' },
  { re: /\bGDPR\b/iu, title: 'GDPR 数据合规' },
  { re: /\bUL(?:\s*认证)?\b/u, title: 'UL 安全标准' },
]

const CHANNEL_PATTERNS: readonly { readonly re: RegExp; readonly title: string }[] = [
  { re: /\bAmazon\b|亚马逊/iu, title: 'Amazon' },
  { re: /\bShopify\b/iu, title: 'Shopify' },
  { re: /TikTok\s*Shop|\bTikTok\b/iu, title: 'TikTok Shop' },
  { re: /\bTemu\b/iu, title: 'Temu' },
]

/**
 * Deterministic lightweight knowledge-graph extraction from imported documents or notes.
 * Upserts distinct cross-border markets, regulations, and channels plus typed relations
 * (`requires`, `channel`) without calling any external LLM.
 */
export function extractAndUpsertKnowledgeGraphFromText(
  root: string,
  input: { readonly title: string; readonly text: string; readonly sourceRef?: string },
): { readonly extractedEntities: number; readonly extractedEdges: number } {
  const sample = `${input.title}\n${input.text.slice(0, 24_000)}`
  const markets: ExtractedSignal[] = MARKET_PATTERNS
    .filter((p) => p.re.test(sample))
    .map((p) => ({ type: 'market', title: p.title, summary: `自动抽取自：${input.title.slice(0, 80)}` }))
  const regulations: ExtractedSignal[] = REGULATION_PATTERNS
    .filter((p) => p.re.test(sample))
    .map((p) => ({ type: 'regulation', title: p.title, summary: `自动抽取自：${input.title.slice(0, 80)}` }))
  const channels: ExtractedSignal[] = CHANNEL_PATTERNS
    .filter((p) => p.re.test(sample))
    .map((p) => ({ type: 'channel', title: p.title, summary: `自动抽取自：${input.title.slice(0, 80)}` }))

  const signals = [...markets, ...regulations, ...channels]
  if (signals.length < 2) return { extractedEntities: 0, extractedEdges: 0 }

  const store = readGraphStore(root)
  if (store.state !== 'read') return { extractedEntities: 0, extractedEdges: 0 }
  const now = new Date().toISOString()
  const entities = [...store.entities]
  const edges = [...store.edges]
  const entityIds = new Set(entities.map((e) => e.entityId))
  const edgeIds = new Set(edges.map((e) => e.edgeId))
  const keyToId = new Map(entities.map((e) => [`${e.type}\u001f${e.title}`, e.entityId]))

  let extractedEntities = 0
  let extractedEdges = 0
  const ensureEntity = (sig: ExtractedSignal): string | null => {
    const key = `${sig.type}\u001f${sig.title}`
    const existingId = keyToId.get(key)
    if (existingId !== undefined) return existingId
    if (entities.length >= MAX_ENTITIES) return null
    const entityId = mintId('GENT', entityIds)
    entityIds.add(entityId)
    keyToId.set(key, entityId)
    entities.push({
      entityId,
      type: sig.type,
      title: sig.title,
      summary: sig.summary,
      status: 'current',
      facts: input.sourceRef
        ? [{ text: sig.summary, source: input.sourceRef.slice(0, 200), at: now, status: 'current' }]
        : [],
      createdAt: now,
      updatedAt: now,
    })
    extractedEntities += 1
    return entityId
  }

  const marketIds = markets.map(ensureEntity).filter((id): id is string => id !== null)
  const regIds = regulations.map(ensureEntity).filter((id): id is string => id !== null)
  const channelIds = channels.map(ensureEntity).filter((id): id is string => id !== null)

  const addEdgeIfNew = (fromId: string, toId: string, kind: GraphEdgeKind): void => {
    if (fromId === toId || edges.length >= MAX_EDGES) return
    if (edges.some((e) => e.fromId === fromId && e.toId === toId && e.kind === kind)) return
    const edgeId = mintId('GEDG', edgeIds)
    edgeIds.add(edgeId)
    edges.push({ edgeId, fromId, toId, kind, createdAt: now })
    extractedEdges += 1
  }

  for (const mId of marketIds) {
    for (const rId of regIds) addEdgeIfNew(mId, rId, 'requires')
    for (const cId of channelIds) addEdgeIfNew(mId, cId, 'channel')
  }

  if (extractedEntities > 0 && !writeEnvelope(graphEntitiesPath(root), GRAPH_ENTITIES_SCHEMA, entities)) {
    return { extractedEntities: 0, extractedEdges: 0 }
  }
  if (extractedEdges > 0 && !writeEnvelope(graphEdgesPath(root), GRAPH_EDGES_SCHEMA, edges)) {
    return { extractedEntities, extractedEdges: 0 }
  }
  return { extractedEntities, extractedEdges }
}
