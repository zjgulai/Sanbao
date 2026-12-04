/** Figma knowledge-graph domain (S042, DB-9): `/.sage/knowledge/graph` — device-local
 * business entity/edge stores plus the merged read projection (expert nodes + computed
 * collaboration edges) behind local-system admission. Drives the REAL runner through the
 * REAL route with the REAL wiring so the round-trip is proven end to end. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { EXPERT_REGISTRY } from '../src/product/expert-registry.generated.js'
import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { createKnowledgeAndCollaborationWiring } from '../src/main/main-collaboration-knowledge-wiring.js'
import { readGraphStore } from '../src/main/knowledge/graph-store.js'
import type { SagePaths } from '../src/profile/paths.js'

const caller = { correlation: 'graph:one' } as const

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    await cleanup()
    cleanup = cleanups.pop()
  }
})

async function freshRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'sage-graph-route-'))
  cleanups.push(() => rm(root, { recursive: true, force: true }))
  return root
}

function assemble(root: string): ReturnType<typeof createUnavailableFirstService> {
  const wiring = createKnowledgeAndCollaborationWiring({ root } as SagePaths)
  return createSageAppServiceProviders({
    viewState: { status: 'ready', message: 'private-runtime-message', retryable: false },
    vault: {
      status: () => 'signed-out',
      snapshot: () => ({ status: 'signed-out' as const, displayName: null }),
      identitySession: () => null,
      signOut: () => undefined,
    } as never,
    adapter: { startLogin: async () => ({ ok: false as const, code: 'probe' }) } as never,
    callerBinding: caller,
    framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 7 }) as never,
    ...wiring.graphWiring,
  })
}

function call(
  providers: ReturnType<typeof createUnavailableFirstService>,
  path: string,
  method: string,
  body?: unknown,
  callerBinding: typeof caller | null = caller,
) {
  return handleSageServiceRequest(
    new Request(`dsh-app://app${path}`, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    }),
    { callerBinding, providers },
  )
}

const entityBody = {
  action: 'entity-create',
  type: 'regulation',
  title: 'WEEE 注册',
  summary: '德国市场电器回收注册要求',
  facts: [{ text: '注册周期 4–6 周', source: '官网公告', status: 'current' }],
}

describe('knowledge graph routes', () => {
  it('GET /.sage/knowledge/graph answers the merged projection on a fresh root', async () => {
    const response = await call(assemble(await freshRoot()), '/.sage/knowledge/graph', 'GET')
    expect(response.status).toBe(200)
    const body = await response.json() as Record<string, unknown>
    expect(body.entities).toEqual([])
    expect(body.edges).toEqual([])
    expect(body.expertNodes).toHaveLength(EXPERT_REGISTRY.experts.length)
    expect(body.collaborationEdges).toEqual([])
    expect(typeof body.capturedAt).toBe('string')
  })

  it('POST entity-create → edge-create → GET round-trips the business family', async () => {
    const root = await freshRoot()
    const providers = assemble(root)
    const a = await call(providers, '/.sage/knowledge/graph', 'POST', entityBody)
    const receiptA = await a.json() as Record<string, unknown>
    expect(receiptA.state).toBe('saved')
    const aId = String(receiptA.id)
    expect(aId).toMatch(/^GENT-[A-Z0-9]{8}$/u)

    const b = await call(providers, '/.sage/knowledge/graph', 'POST', {
      action: 'entity-create', type: 'market', title: '德国市场',
    })
    const bId = String((await b.json() as Record<string, unknown>).id)

    const edge = await call(providers, '/.sage/knowledge/graph', 'POST', {
      action: 'edge-create', fromId: aId, toId: bId, edgeKind: 'belongs-to',
    })
    const edgeReceipt = await edge.json() as Record<string, unknown>
    expect(edgeReceipt.state).toBe('saved')
    expect(String(edgeReceipt.id)).toMatch(/^GEDG-[A-Z0-9]{8}$/u)

    const read = await call(providers, '/.sage/knowledge/graph', 'GET')
    const body = await read.json() as { entities: unknown[], edges: { kind: string }[] }
    expect(body.entities).toHaveLength(2)
    expect(body.edges).toHaveLength(1)
    expect(body.edges[0]?.kind).toBe('belongs-to')
    const store = readGraphStore(root)
    expect(store.state).toBe('read')
  })

  it('rejects malformed bodies with invalid-graph-request and writes nothing', async () => {
    const root = await freshRoot()
    const providers = assemble(root)
    for (const body of [
      '{not json',
      { action: 'entity-create', type: 'regulation' },
      { action: 'edge-create', fromId: 'GENT-AAAAAAAA', toId: 'GENT-BBBBBBBB', kind: 'belongs-to' },
      { action: 'edge-remove', edgeId: 'BAD' },
      { action: 'unknown' },
    ]) {
      const response = await call(providers, '/.sage/knowledge/graph', 'POST', body)
      expect(response.status).toBe(400)
      const parsed = await response.json() as Record<string, unknown>
      expect(parsed.code).toBe('invalid-graph-request')
    }
    const store = readGraphStore(root)
    expect(store.state === 'read' && store.entities.length === 0).toBe(true)
  })

  it('entity-remove keeps the store verdict for in-use entities (entity-in-use)', async () => {
    const root = await freshRoot()
    const providers = assemble(root)
    const a = await call(providers, '/.sage/knowledge/graph', 'POST', entityBody)
    const aId = String((await a.json() as Record<string, unknown>).id)
    const b = await call(providers, '/.sage/knowledge/graph', 'POST', {
      action: 'entity-create', type: 'channel', title: 'Amazon.de',
    })
    const bId = String((await b.json() as Record<string, unknown>).id)
    await call(providers, '/.sage/knowledge/graph', 'POST', {
      action: 'edge-create', fromId: aId, toId: bId, edgeKind: 'channel',
    })
    const removed = await call(providers, '/.sage/knowledge/graph', 'POST', {
      action: 'entity-remove', entityId: aId,
    })
    const verdict = await removed.json() as Record<string, unknown>
    expect(verdict.state).toBe('rejected')
    expect(verdict.code).toBe('entity-in-use')
  })

  it('denies the route without a caller binding', async () => {
    const response = await call(assemble(await freshRoot()), '/.sage/knowledge/graph', 'GET', undefined, null)
    expect(response.status).toBe(403)
  })

  it('answers its own named denial while the provider is absent', async () => {
    const response = await call(createUnavailableFirstService(null), '/.sage/knowledge/graph', 'GET')
    expect(response.status).toBe(200)
    const body = await response.json() as Record<string, unknown>
    expect(body).toMatchObject({ code: 'knowledge-graph-unavailable' })
  })
})
