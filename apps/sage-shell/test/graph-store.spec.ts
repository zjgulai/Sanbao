import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { EXPERT_REGISTRY } from '../src/product/expert-registry.generated.js'
import type { GraphWriteRequest } from '../src/appservice/contracts.js'
import {
  GRAPH_EDGES_SCHEMA,
  GRAPH_ENTITIES_SCHEMA,
  graphEdgesPath,
  graphEntitiesPath,
  mutateGraphStore,
  readGraphStore,
  readKnowledgeGraphProjection,
} from '../src/main/knowledge/graph-store.js'

const roots: string[] = []
const root = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'sage-graph-'))
  roots.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const entityCreate = (over: Partial<Extract<GraphWriteRequest, { kind: 'entity-create' }>> = {}): GraphWriteRequest => ({
  kind: 'entity-create',
  type: 'regulation',
  title: 'WEEE 注册',
  summary: '德国市场电器回收注册要求',
  ...over,
})

const savedId = (outcome: ReturnType<typeof mutateGraphStore>): string => {
  expect(outcome.state).toBe('saved')
  if (outcome.state !== 'saved') throw new Error('unreachable')
  return outcome.id
}

describe('graph store', () => {
  it('reads absent stores as an honest empty read', () => {
    expect(readGraphStore(root())).toEqual({ state: 'read', entities: [], edges: [], capturedAt: expect.any(String) })
  })

  it('creates an entity with normalized facts and mints a GENT- id', () => {
    const dir = root()
    const outcome = mutateGraphStore(dir, entityCreate({
      facts: [{ text: '注册周期 4–6 周', source: '官网公告', at: '2026-01-01T00:00:00.000Z', status: 'current' }, { text: '旧口径约 8 周' }],
    }))
    const id = savedId(outcome)
    expect(id).toMatch(/^GENT-[A-Z0-9]{8}$/u)
    const read = readGraphStore(dir)
    if (read.state !== 'read') throw new Error('unreachable')
    const entity = read.entities[0]
    expect(entity?.title).toBe('WEEE 注册')
    expect(entity?.facts).toHaveLength(2)
    expect(entity?.facts[1]).toEqual({ text: '旧口径约 8 周', source: null, at: null, status: 'current' })
    const raw = JSON.parse(readFileSync(graphEntitiesPath(dir), 'utf8'))
    expect(raw.schemaVersion).toBe(GRAPH_ENTITIES_SCHEMA)
  })

  it('updates and removes an entity; removal is blocked while edges reference it', () => {
    const dir = root()
    const a = savedId(mutateGraphStore(dir, entityCreate({ title: '德国市场' })))
    const b = savedId(mutateGraphStore(dir, entityCreate({ type: 'market', title: 'Amazon.de 小家电类目' })))
    const edge = mutateGraphStore(dir, { kind: 'edge-create', fromId: a, toId: b, edgeKind: 'belongs-to' })
    expect(edge.state).toBe('saved')
    expect(mutateGraphStore(dir, { kind: 'entity-remove', entityId: a })).toMatchObject({ state: 'rejected', code: 'entity-in-use' })
    const edgeId = savedId(edge)
    expect(mutateGraphStore(dir, { kind: 'edge-remove', edgeId }).state).toBe('saved')
    expect(mutateGraphStore(dir, { kind: 'entity-update', entityId: a, status: 'superseded' }).state).toBe('saved')
    expect(mutateGraphStore(dir, { kind: 'entity-remove', entityId: a }).state).toBe('saved')
    const read = readGraphStore(dir)
    if (read.state !== 'read') throw new Error('unreachable')
    expect(read.entities.map((e) => e.entityId)).toEqual([b])
    expect(read.entities[0]?.status).toBe('current')
  })

  it('rejects duplicate edges and unknown endpoints', () => {
    const dir = root()
    const a = savedId(mutateGraphStore(dir, entityCreate()))
    const b = savedId(mutateGraphStore(dir, entityCreate({ title: 'EPR / LUCID 登记' })))
    const first = { kind: 'edge-create' as const, fromId: a, toId: b, edgeKind: 'requires' as const }
    expect(mutateGraphStore(dir, first).state).toBe('saved')
    expect(mutateGraphStore(dir, first)).toMatchObject({ state: 'rejected', code: 'edge-duplicate' })
    expect(mutateGraphStore(dir, { kind: 'edge-create', fromId: a, toId: 'GENT-ZZZZZZZZ', edgeKind: 'references' }))
      .toMatchObject({ state: 'rejected', code: 'edge-endpoint-unknown' })
  })

  it('reports unavailable on a malformed store instead of an empty read', () => {
    const dir = root()
    mkdirSync(join(dir, 'knowledge'), { recursive: true })
    writeFileSync(graphEntitiesPath(dir), '{"schemaVersion":"bogus","entries":[]}', 'utf8')
    expect(readGraphStore(dir)).toEqual({ state: 'unavailable' })
    expect(mutateGraphStore(dir, entityCreate())).toEqual({ state: 'unavailable' })
    writeFileSync(graphEntitiesPath(dir), JSON.stringify({ schemaVersion: GRAPH_ENTITIES_SCHEMA, entries: [{ entityId: 'bad' }] }), 'utf8')
    expect(readGraphStore(dir)).toEqual({ state: 'unavailable' })
  })

  it('projects expert nodes from the builtin registry plus custom experts', () => {
    const dir = root()
    const projection = readKnowledgeGraphProjection(dir)
    if ('state' in projection) throw new Error('unreachable')
    expect(projection.expertNodes.length).toBe(EXPERT_REGISTRY.experts.length)
    expect(projection.expertNodes[0]?.family).toBe('expert')
    expect(projection.expertNodes.every((n) => n.origin === 'builtin')).toBe(true)
    expect(projection.collaborationEdges).toEqual([])
  })

  it('computes collaboration and handoff edges from flow runs inside the 90-day window', () => {
    const dir = root()
    mkdirSync(join(dir, 'matters'), { recursive: true })
    const now = new Date().toISOString()
    const old = new Date(Date.now() - 120 * 24 * 60 * 60 * 1000).toISOString()
    writeFileSync(join(dir, 'matters', 'flow-runs.json'), JSON.stringify([
      {
        runId: 'flr-1', flowId: 'wf-1',
        ownerExpertIds: ['AGT-015', 'AGT-019', 'AGT-044'],
        handoffContract: 'AGT-015(a.csv) -> AGT-019(b.md) -> AGT-044(c.md)',
        failurePolicy: 'completed-with-failures', recordedAt: now,
      },
      {
        runId: 'flr-old', flowId: 'wf-1',
        ownerExpertIds: ['AGT-001', 'AGT-002'],
        handoffContract: 'AGT-001 -> AGT-002',
        failurePolicy: 'completed-with-failures', recordedAt: old,
      },
    ]), 'utf8')
    const projection = readKnowledgeGraphProjection(dir)
    if ('state' in projection) throw new Error('unreachable')
    const collab = projection.collaborationEdges.filter((e) => e.kind === 'collaborates')
    // AGT-015/019/044 pairwise both directions = 6 edges; the stale run contributes none.
    expect(collab).toHaveLength(6)
    expect(collab.every((e) => e.sources.includes('flow-run'))).toBe(true)
    const handoffs = projection.collaborationEdges.filter((e) => e.kind === 'handoff')
    expect(handoffs.map((e) => `${e.fromId}>${e.toId}`)).toEqual([
      'expert:AGT-015>expert:AGT-019',
      'expert:AGT-019>expert:AGT-044',
    ])
  })

  it('computes executed-collaborates and executed-handoff edges only from succeeded Playbook run steps (ADR-0493 P1)', () => {
    const dir = root()
    mkdirSync(join(dir, 'playbooks'), { recursive: true })
    const now = new Date().toISOString()
    writeFileSync(join(dir, 'playbooks', 'runs.json'), JSON.stringify([
      {
        runRef: 'run-unexecuted',
        playbookRef: 'pb-1',
        playbookName: '未执行编排',
        stepCount: 2,
        startedAt: now,
        steps: [
          { ordinal: 1, instruction: '步一', expertRef: 'AGT-001', status: 'unrun', outputRef: null, reason: null, startedAt: null, endedAt: null },
          { ordinal: 2, instruction: '步二', expertRef: 'AGT-002', status: 'unrun', outputRef: null, reason: null, startedAt: null, endedAt: null },
        ],
      },
      {
        runRef: 'run-executed',
        playbookRef: 'pb-2',
        playbookName: '已执行编排',
        stepCount: 2,
        startedAt: now,
        steps: [
          { ordinal: 1, instruction: '步一', expertRef: 'AGT-015', status: 'succeeded', outputRef: 'ART-1', reason: null, startedAt: now, endedAt: now },
          { ordinal: 2, instruction: '步二', expertRef: 'AGT-019', status: 'succeeded', outputRef: 'ART-2', reason: null, startedAt: now, endedAt: now },
        ],
      },
    ]), 'utf8')
    const projection = readKnowledgeGraphProjection(dir)
    if ('state' in projection) throw new Error('unreachable')
    // Unrun steps must produce zero edges; succeeded steps produce distinct executed-* kinds.
    const execCollab = projection.collaborationEdges.filter((e) => e.kind === 'executed-collaborates')
    expect(execCollab.map((e) => `${e.fromId}>${e.toId}`)).toEqual([
      'expert:AGT-015>expert:AGT-019',
      'expert:AGT-019>expert:AGT-015',
    ])
    expect(execCollab.every((e) => e.sources.includes('playbook-run'))).toBe(true)
    const execHandoff = projection.collaborationEdges.filter((e) => e.kind === 'executed-handoff')
    expect(execHandoff.map((e) => `${e.fromId}>${e.toId}`)).toEqual([
      'expert:AGT-015>expert:AGT-019',
    ])
  })

  it('projects DAG executed-handoff edges along dependsOn without fabricating handoffs between parallel steps (ADR-0493 P3)', () => {
    const dir = root()
    mkdirSync(join(dir, 'playbooks'), { recursive: true })
    const now = new Date().toISOString()
    writeFileSync(join(dir, 'playbooks', 'runs.json'), JSON.stringify([
      {
        runRef: 'run-dag-p3',
        playbookRef: 'pb-dag',
        playbookName: '并行汇聚编排',
        stepCount: 3,
        startedAt: now,
        steps: [
          { ordinal: 1, instruction: '并行步一', expertRef: 'AGT-015', dependsOn: [], status: 'succeeded', outputRef: 'out-1', reason: null, startedAt: now, endedAt: now },
          { ordinal: 2, instruction: '并行步二', expertRef: 'AGT-019', dependsOn: [], status: 'succeeded', outputRef: 'out-2', reason: null, startedAt: now, endedAt: now },
          { ordinal: 3, instruction: '汇聚步三', expertRef: 'AGT-044', dependsOn: [1, 2], status: 'succeeded', outputRef: 'out-3', reason: null, startedAt: now, endedAt: now },
        ],
      },
    ]), 'utf8')
    const projection = readKnowledgeGraphProjection(dir)
    if ('state' in projection) throw new Error('unreachable')
    const execHandoff = projection.collaborationEdges.filter((e) => e.kind === 'executed-handoff')
    // Step 1 and Step 2 ran in parallel (dependsOn: []), so AGT-015 -> AGT-019 is NOT a handoff;
    // Step 3 depends on [1, 2], so both AGT-015 -> AGT-044 and AGT-019 -> AGT-044 are handoffs.
    expect(execHandoff.map((e) => `${e.fromId}>${e.toId}`)).toEqual([
      'expert:AGT-015>expert:AGT-044',
      'expert:AGT-019>expert:AGT-044',
    ])
    const execCollab = projection.collaborationEdges.filter((e) => e.kind === 'executed-collaborates')
    expect(execCollab).toHaveLength(6)
  })

  it('merges stored business edges into the projection unchanged', () => {
    const dir = root()
    const a = savedId(mutateGraphStore(dir, entityCreate({ title: 'Amazon.de' })))
    const b = savedId(mutateGraphStore(dir, entityCreate({ type: 'channel', title: '德国站' })))
    mutateGraphStore(dir, { kind: 'edge-create', fromId: a, toId: b, edgeKind: 'channel' })
    const projection = readKnowledgeGraphProjection(dir)
    if ('state' in projection) throw new Error('unreachable')
    expect(projection.entities).toHaveLength(2)
    expect(projection.edges).toHaveLength(1)
    expect(projection.edges[0]?.kind).toBe('channel')
    expect(projection.expertNodes.length).toBe(EXPERT_REGISTRY.experts.length)
    const rawEdges = JSON.parse(readFileSync(graphEdgesPath(dir), 'utf8'))
    expect(rawEdges.schemaVersion).toBe(GRAPH_EDGES_SCHEMA)
  })
})
