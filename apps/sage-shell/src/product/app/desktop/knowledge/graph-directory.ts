/** Figma knowledge-graph domain (S042, DB-9): renderer wire contract for
 *  `GET /.sage/knowledge/graph`. The route answers the merged projection — business
 *  entities/edges from the two Sage-owned stores, expert nodes materialized at read
 *  time, and collaboration edges computed from flow runs and review reports. This file
 *  is the ONLY place the wire shape is parsed; views consume `DesktopKnowledgeGraph`. */

import type { GraphComputedEdgeKind, GraphEdgeKind, GraphEntityStatus, GraphEntityType } from '../../../../appservice/contracts.js'
import { isRecord } from '../../../../base/record.js'

export type { GraphComputedEdgeKind, GraphEdgeKind, GraphEntityStatus, GraphEntityType } from '../../../../appservice/contracts.js'

export interface DesktopGraphFact {
  readonly text: string
  readonly source: string | null
  readonly at: string | null
  readonly status: GraphEntityStatus
}

export interface DesktopGraphEntity {
  readonly entityId: string
  readonly type: GraphEntityType
  readonly title: string
  readonly summary: string | null
  readonly status: GraphEntityStatus
  readonly facts: readonly DesktopGraphFact[]
}

export interface DesktopGraphEdge {
  readonly edgeId: string
  readonly fromId: string
  readonly toId: string
  readonly kind: GraphEdgeKind
}

export interface DesktopGraphExpertNode {
  readonly nodeId: string
  readonly family: 'expert'
  readonly expertId: string
  readonly alias: string
  readonly title: string
  readonly origin: 'builtin' | 'custom'
}

export interface DesktopGraphComputedEdge {
  readonly fromId: string
  readonly toId: string
  readonly kind: GraphComputedEdgeKind
  readonly count: number
  readonly lastSeenAt: string
  readonly sources: readonly string[]
}

export type DesktopKnowledgeGraph =
  | {
    readonly state: 'read'
    readonly entities: readonly DesktopGraphEntity[]
    readonly edges: readonly DesktopGraphEdge[]
    readonly expertNodes: readonly DesktopGraphExpertNode[]
    readonly collaborationEdges: readonly DesktopGraphComputedEdge[]
    readonly capturedAt: string
  }
  | { readonly state: 'unavailable'; readonly code: string }

const ENTITY_TYPES: readonly GraphEntityType[] = ['market', 'competitor', 'regulation', 'product', 'channel', 'matter']
const STATUSES: readonly GraphEntityStatus[] = ['current', 'superseded']
const EDGE_KINDS: readonly GraphEdgeKind[] = ['belongs-to', 'requires', 'plans-enter', 'channel', 'references']
const COMPUTED_KINDS: readonly GraphComputedEdgeKind[] = ['collaborates', 'handoff', 'executed-collaborates', 'executed-handoff']

const isOneOf = <T extends string>(value: unknown, allowed: readonly T[]): value is T =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value)

function parseFact(value: unknown): DesktopGraphFact | null {
  if (!isRecord(value)) return null
  if (typeof value.text !== 'string' || value.text === '') return null
  if (!(value.source === null || typeof value.source === 'string')) return null
  if (!(value.at === null || typeof value.at === 'string')) return null
  if (!isOneOf(value.status, STATUSES)) return null
  return { text: value.text, source: value.source, at: value.at, status: value.status }
}

function parseEntity(value: unknown): DesktopGraphEntity | null {
  if (!isRecord(value)) return null
  if (typeof value.entityId !== 'string' || typeof value.title !== 'string' || value.title === '') return null
  if (!isOneOf(value.type, ENTITY_TYPES) || !isOneOf(value.status, STATUSES)) return null
  if (!(value.summary === null || typeof value.summary === 'string')) return null
  if (!Array.isArray(value.facts)) return null
  const facts: DesktopGraphFact[] = []
  for (const item of value.facts) {
    const fact = parseFact(item)
    if (fact === null) return null
    facts.push(fact)
  }
  return {
    entityId: value.entityId, type: value.type, title: value.title,
    summary: value.summary, status: value.status, facts,
  }
}

function parseEdge(value: unknown): DesktopGraphEdge | null {
  if (!isRecord(value)) return null
  if (typeof value.edgeId !== 'string' || typeof value.fromId !== 'string' || typeof value.toId !== 'string') return null
  if (!isOneOf(value.kind, EDGE_KINDS)) return null
  return { edgeId: value.edgeId, fromId: value.fromId, toId: value.toId, kind: value.kind }
}

function parseExpertNode(value: unknown): DesktopGraphExpertNode | null {
  if (!isRecord(value)) return null
  if (typeof value.nodeId !== 'string' || typeof value.expertId !== 'string') return null
  if (typeof value.alias !== 'string' || typeof value.title !== 'string') return null
  if (value.family !== 'expert') return null
  if (value.origin !== 'builtin' && value.origin !== 'custom') return null
  return {
    nodeId: value.nodeId, family: 'expert', expertId: value.expertId,
    alias: value.alias, title: value.title, origin: value.origin,
  }
}

function parseComputedEdge(value: unknown): DesktopGraphComputedEdge | null {
  if (!isRecord(value)) return null
  if (typeof value.fromId !== 'string' || typeof value.toId !== 'string') return null
  if (!isOneOf(value.kind, COMPUTED_KINDS)) return null
  if (typeof value.count !== 'number' || !Number.isSafeInteger(value.count) || value.count < 1) return null
  if (typeof value.lastSeenAt !== 'string' || !Array.isArray(value.sources)) return null
  if (!value.sources.every((source) => typeof source === 'string')) return null
  return {
    fromId: value.fromId, toId: value.toId, kind: value.kind,
    count: value.count, lastSeenAt: value.lastSeenAt, sources: value.sources as string[],
  }
}

function parseArray<T>(value: unknown, parse: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(value)) return null
  const out: T[] = []
  for (const item of value) {
    const parsed = parse(item)
    if (parsed === null) return null
    out.push(parsed)
  }
  return out
}

/** Strict parse: a malformed projection answers `unavailable` with the wire's own code —
 *  the view must never paint a half-parsed graph. */
export function parseKnowledgeGraph(input: unknown): DesktopKnowledgeGraph {
  if (!isRecord(input)) return { state: 'unavailable', code: 'knowledge-graph-unavailable' }
  if (input.state === 'unavailable') {
    return { state: 'unavailable', code: typeof input.code === 'string' ? input.code : 'knowledge-graph-unavailable' }
  }
  const entities = parseArray(input.entities, parseEntity)
  const edges = parseArray(input.edges, parseEdge)
  const expertNodes = parseArray(input.expertNodes, parseExpertNode)
  const collaborationEdges = parseArray(input.collaborationEdges, parseComputedEdge)
  if (entities === null || edges === null || expertNodes === null || collaborationEdges === null
    || typeof input.capturedAt !== 'string') {
    return { state: 'unavailable', code: 'knowledge-graph-unavailable' }
  }
  return {
    state: 'read', entities, edges, expertNodes, collaborationEdges,
    capturedAt: input.capturedAt,
  }
}

export async function fetchKnowledgeGraph(): Promise<DesktopKnowledgeGraph> {
  try {
    const response = await fetch('/.sage/knowledge/graph')
    return parseKnowledgeGraph(await response.json())
  } catch {
    return { state: 'unavailable', code: 'knowledge-graph-unavailable' }
  }
}

export interface GraphFactMutation {
  readonly text: string
  readonly source?: string | null
  readonly at?: string | null
  readonly status?: GraphEntityStatus
}

export type GraphMutationRequest =
  | {
    readonly action: 'entity-create'
    readonly type: GraphEntityType
    readonly title: string
    readonly summary?: string | null
    readonly status?: GraphEntityStatus
    readonly facts?: readonly GraphFactMutation[]
  }
  | {
    readonly action: 'entity-update'
    readonly entityId: string
    readonly title?: string
    readonly summary?: string | null
    readonly status?: GraphEntityStatus
    readonly facts?: readonly GraphFactMutation[]
  }
  | { readonly action: 'entity-remove'; readonly entityId: string }
  | { readonly action: 'edge-create'; readonly fromId: string; readonly toId: string; readonly edgeKind: GraphEdgeKind }
  | { readonly action: 'edge-remove'; readonly edgeId: string }

export async function postKnowledgeGraph(body: GraphMutationRequest | Record<string, unknown>): Promise<{ readonly state: string, readonly id?: string, readonly code?: string, readonly message?: string }> {
  try {
    const response = await fetch('/.sage/knowledge/graph', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    return await response.json() as { state: string, id?: string, code?: string, message?: string }
  } catch {
    return { state: 'unavailable', code: 'knowledge-graph-unavailable' }
  }
}
