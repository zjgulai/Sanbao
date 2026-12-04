/** Figma expert directory domain: `/.sage/experts` + `/.sage/teams` — device-local
 * catalogue data behind local-system admission. Drives the REAL runner through the REAL
 * route with the REAL wiring so the store round-trip is proven end to end. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { createKnowledgeAndCollaborationWiring } from '../src/main/main-collaboration-knowledge-wiring.js'
import { readExpertDirectory } from '../src/main/extensions/expert-directory-store.js'
import type { SagePaths } from '../src/profile/paths.js'

const caller = { correlation: 'experts:one' } as const

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    await cleanup()
    cleanup = cleanups.pop()
  }
})

async function freshRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'sage-expert-route-'))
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
    ...wiring.expertDirectoryWiring,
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

describe('expert directory routes', () => {
  it('GET /.sage/experts answers an honest empty read on a fresh root', async () => {
    const response = await call(assemble(await freshRoot()), '/.sage/experts', 'GET')
    expect(response.status).toBe(200)
    const body = await response.json() as Record<string, unknown>
    expect(body.state).toBe('read')
    expect(body.experts).toEqual([])
  })

  it('POST create → GET read round-trips a USR- expert through the real store', async () => {
    const root = await freshRoot()
    const providers = assemble(root)
    const created = await call(providers, '/.sage/experts', 'POST', {
      action: 'create', name: '小满', role: '私域运营', duty: '负责社群与复购',
      skills: ['社群运营'], tools: ['工作区文件'], knowledge: '社群 SOP',
    })
    expect(created.status).toBe(200)
    const createdBody = await created.json() as Record<string, unknown>
    expect(createdBody.state).toBe('saved')
    expect(String(createdBody.id)).toMatch(/^USR-[A-Z0-9]{8}$/u)

    const listed = await call(providers, '/.sage/experts', 'GET')
    const listedBody = await listed.json() as { experts: { expertId: string, name: string }[] }
    expect(listedBody.experts).toHaveLength(1)
    expect(listedBody.experts[0]?.name).toBe('小满')

    const persisted = readExpertDirectory(root)
    expect(persisted.state).toBe('read')
    if (persisted.state === 'read') expect(persisted.experts[0]?.expertId).toBe(createdBody.id)
  })

  it('POST /.sage/teams validates members against the built-in registry', async () => {
    const providers = assemble(await freshRoot())
    const bad = await call(providers, '/.sage/teams', 'POST', {
      action: 'create', name: '组', memberRefs: ['AGT-001', 'NOPE-1'],
    })
    const badBody = await bad.json() as Record<string, unknown>
    expect(badBody).toMatchObject({ state: 'rejected', code: 'team-member-unknown' })

    const good = await call(providers, '/.sage/teams', 'POST', {
      action: 'create', name: '增长组', memberRefs: ['AGT-001'],
    })
    const goodBody = await good.json() as Record<string, unknown>
    expect(goodBody.state).toBe('saved')
    expect(String(goodBody.id)).toMatch(/^TEAM-[A-Z0-9]{8}$/u)
  })

  it('rejects a malformed body with its own named 400', async () => {
    const response = await call(assemble(await freshRoot()), '/.sage/experts', 'POST', { action: 'create' })
    expect(response.status).toBe(400)
    const body = await response.json() as Record<string, unknown>
    expect(body.code).toBe('invalid-expert-request')
  })

  it('rejects a team action posted to the experts route', async () => {
    const response = await call(assemble(await freshRoot()), '/.sage/experts', 'POST', {
      action: 'create', name: 't', memberRefs: ['AGT-001'],
    })
    expect(response.status).toBe(400)
  })

  it('denies an unverified caller before the store is touched', async () => {
    const root = await freshRoot()
    const response = await call(assemble(root), '/.sage/experts', 'POST', {
      action: 'create', name: 'x', role: 'r', duty: 'd',
    }, null)
    expect(response.status).toBe(403)
    const persisted = readExpertDirectory(root)
    if (persisted.state === 'read') expect(persisted.experts).toHaveLength(0)
  })

  it('answers its own named denial while the provider is absent', async () => {
    const response = await call(createUnavailableFirstService(null), '/.sage/teams', 'GET')
    expect(response.status).toBe(200)
    const body = await response.json() as Record<string, unknown>
    expect(body).toMatchObject({ code: 'expert-directory-store-unavailable' })
  })
})
