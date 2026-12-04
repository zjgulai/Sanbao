/** A16 (ADR-0501): the experience loop at the store and route seams.
 *
 *  The acceptance line: a real failure sample can travel the chain into a proposal, and a
 *  proposal WITHOUT A03 regression evidence cannot be promoted. Drafts must never enter the
 *  recall chain (memory/items.json) before a human promotes them. */
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { createKnowledgeAndCollaborationWiring } from '../src/main/main-collaboration-knowledge-wiring.js'
import { readMemoryStore } from '../src/main/memory/memory-store.js'
import { proposalsPath, readProposals } from '../src/main/knowledge/proposal-store.js'
import { recallMemory } from '../src/main/memory/memory-recall.js'
import type { SagePaths } from '../src/profile/paths.js'

const caller = { correlation: 'memory:one' } as const
const TASK_REF = 'docs/eval/runs/2026-11-19-task-12.json'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    await cleanup()
    cleanup = cleanups.pop()
  }
})

async function freshRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'sage-evolution-'))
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
    ...wiring.memoryWiring,
  })
}

function request(providers: ReturnType<typeof createUnavailableFirstService>, init: { method: 'GET' } | { method: 'POST', body: unknown }) {
  return handleSageServiceRequest(
    new Request('dsh-app://app/.sage/memory', {
      method: init.method,
      ...(init.method === 'POST'
        ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(init.body) }
        : {}),
    }),
    { callerBinding: caller, providers } as never,
  )
}

const createProposalBody = {
  action: 'proposal-create',
  clusterKey: 'turn-timeout',
  content: '超时先检查工作区网络与模型路由，再重试步骤。',
  sampleRefs: ['run:1#2', 'run:2#1'],
}

async function savedProposalId(root: string): Promise<string> {
  const response = await request(assemble(root), { method: 'POST', body: createProposalBody })
  const body = await response.json() as { state: string, id?: string }
  expect(body.state).toBe('saved')
  return body.id as string
}

describe('A16 proposal ledger through the real route', () => {
  it('creates a draft that the read returns and the recall chain never sees', async () => {
    const root = await freshRoot()
    const providers = assemble(root)
    const created = await request(providers, { method: 'POST', body: createProposalBody })
    expect(await created.json()).toMatchObject({ state: 'saved', entity: 'proposal' })

    const read = await request(providers, { method: 'GET' })
    const body = await read.json() as { state: string, items: unknown[], proposals: Array<Record<string, unknown>> }
    expect(body.state).toBe('read')
    expect(body.items).toEqual([])
    expect(body.proposals).toHaveLength(1)
    expect(body.proposals[0]).toMatchObject({
      clusterKey: 'turn-timeout', status: 'draft', regressionEvidenceRef: null, promotedMemoryId: null,
      sampleRefs: ['run:1#2', 'run:2#1'],
    })
    // The draft is not in items.json, and recall (which reads items + knowledge) cannot see it.
    const items = readMemoryStore(root)
    expect(items.state === 'read' ? items.items : null).toEqual([])
    const recall = recallMemory(root, '超时 工作区 模型路由')
    expect(recall.state).toBe('ok')
    if (recall.state === 'ok') expect(recall.hits).toEqual([])
  })

  it('refuses a second draft for the same cluster', async () => {
    const root = await freshRoot()
    const providers = assemble(root)
    expect((await request(providers, { method: 'POST', body: createProposalBody })).status).toBe(200)
    const duplicate = await request(providers, { method: 'POST', body: createProposalBody })
    expect(await duplicate.json()).toMatchObject({ state: 'rejected', code: 'proposal-duplicate' })
  })

  it('cannot promote without A03 regression evidence, and the 400 boundary rejects a bad ref', async () => {
    const root = await freshRoot()
    const providers = assemble(root)
    const proposalId = await savedProposalId(root)

    // The route boundary refuses a ref that is not an A03 run output.
    const malformed = await request(providers, {
      method: 'POST',
      body: { action: 'proposal-promote', proposalId, regressionEvidenceRef: 'latest' },
    })
    expect(malformed.status).toBe(400)

    // The store-level gate is the same grammar; the proposal stays a draft either way.
    const proposals = readProposals(root)
    expect(proposals.state === 'read' ? proposals.proposals[0]?.status : null).toBe('draft')
  })

  it('promotes with evidence into the lessons memory and records the linked memory id', async () => {
    const root = await freshRoot()
    const providers = assemble(root)
    const proposalId = await savedProposalId(root)

    const promoted = await request(providers, {
      method: 'POST',
      body: { action: 'proposal-promote', proposalId, regressionEvidenceRef: TASK_REF },
    })
    expect(await promoted.json()).toMatchObject({ state: 'saved', entity: 'proposal', id: proposalId })

    const store = readMemoryStore(root)
    expect(store.state).toBe('read')
    if (store.state !== 'read') return
    expect(store.items).toHaveLength(1)
    expect(store.items[0]).toMatchObject({
      category: 'lessons',
      content: createProposalBody.content,
      source: { kind: 'proposal', refId: proposalId },
    })
    const proposals = readProposals(root)
    expect(proposals.state === 'read' ? proposals.proposals[0] : null).toMatchObject({
      status: 'promoted',
      regressionEvidenceRef: TASK_REF,
      promotedMemoryId: store.items[0]?.memoryId,
    })

    // A promoted proposal cannot be promoted or discarded again.
    expect(await (await request(providers, {
      method: 'POST',
      body: { action: 'proposal-promote', proposalId, regressionEvidenceRef: TASK_REF },
    })).json()).toMatchObject({ state: 'rejected', code: 'proposal-not-draft' })
    expect(await (await request(providers, { method: 'POST', body: { action: 'proposal-discard', proposalId } })).json())
      .toMatchObject({ state: 'rejected', code: 'proposal-not-draft' })
  })

  it('discards a draft without touching the memory items', async () => {
    const root = await freshRoot()
    const providers = assemble(root)
    const proposalId = await savedProposalId(root)
    expect(await (await request(providers, { method: 'POST', body: { action: 'proposal-discard', proposalId } })).json())
      .toMatchObject({ state: 'saved', entity: 'proposal' })
    const store = readMemoryStore(root)
    expect(store.state === 'read' ? store.items : null).toEqual([])
    const proposals = readProposals(root)
    expect(proposals.state === 'read' ? proposals.proposals[0]?.status : null).toBe('discarded')
  })

  it('names an unreadable proposal ledger instead of returning an empty list', async () => {
    const root = await freshRoot()
    const providers = assemble(root)
    await savedProposalId(root)
    const dir = proposalsPath(root)
    const raw = await readFile(dir, 'utf8')
    const broken = raw.replace('sage.evolution.proposals.v1', 'sage.evolution.proposals.v2')
    const { writeFile } = await import('node:fs/promises')
    await writeFile(dir, broken, 'utf8')

    const read = await request(providers, { method: 'GET' })
    const body = await read.json() as { state: string, proposals: unknown }
    expect(body.state).toBe('read')
    expect(body.proposals).toBeNull()
  })
})
