/** Figma memory domain (S070): `/.sage/memory` — device-local personal memory behind
 * local-system admission. Drives the REAL runner through the REAL route with the REAL
 * wiring so the store round-trip is proven end to end. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { createKnowledgeAndCollaborationWiring } from '../src/main/main-collaboration-knowledge-wiring.js'
import { readMemoryStore } from '../src/main/memory/memory-store.js'
import type { SagePaths } from '../src/profile/paths.js'

const caller = { correlation: 'memory:one' } as const

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    await cleanup()
    cleanup = cleanups.pop()
  }
})

async function freshRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'sage-memory-route-'))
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

describe('memory routes', () => {
  it('GET /.sage/memory answers an honest empty read with default settings on a fresh root', async () => {
    const response = await call(assemble(await freshRoot()), '/.sage/memory', 'GET')
    expect(response.status).toBe(200)
    const body = await response.json() as Record<string, unknown>
    expect(body.state).toBe('read')
    expect(body.items).toEqual([])
    expect(body.settings).toEqual({ autoMemory: true, distillModel: 'sage-standard', recallEnabled: true })
    expect(typeof body.capturedAt).toBe('string')
  })

  it('POST item-create → GET read round-trips a MEM- item through the real store', async () => {
    const root = await freshRoot()
    const providers = assemble(root)
    const created = await call(providers, '/.sage/memory', 'POST', {
      action: 'item-create',
      category: 'about-me',
      content: '主营家用小家电，主要市场为德国、美国；渠道为 Amazon 与独立站',
      source: { kind: 'first-run', refId: '', label: '首次引导' },
    })
    expect(created.status).toBe(200)
    const createdBody = await created.json() as Record<string, unknown>
    expect(createdBody.state).toBe('saved')
    expect(createdBody.entity).toBe('item')
    expect(String(createdBody.id)).toMatch(/^MEM-[A-Z0-9]{8}$/u)

    const listed = await call(providers, '/.sage/memory', 'GET')
    const listedBody = await listed.json() as { items: { memoryId: string, content: string }[] }
    expect(listedBody.items).toHaveLength(1)
    expect(listedBody.items[0]?.content).toContain('德国')

    const persisted = readMemoryStore(root)
    expect(persisted.state).toBe('read')
    if (persisted.state === 'read') expect(persisted.items[0]?.memoryId).toBe(createdBody.id)
  })

  it('POST settings-update persists the three knobs and GET reflects them', async () => {
    const providers = assemble(await freshRoot())
    const saved = await call(providers, '/.sage/memory', 'POST', {
      action: 'settings-update', autoMemory: false, distillModel: 'fast-cheap', recallEnabled: false,
    })
    expect(saved.status).toBe(200)
    expect((await saved.json() as Record<string, unknown>).state).toBe('saved')

    const listed = await call(providers, '/.sage/memory', 'GET')
    const body = await listed.json() as { settings: Record<string, unknown> }
    expect(body.settings).toEqual({ autoMemory: false, distillModel: 'fast-cheap', recallEnabled: false })
  })

  it('POST item-remove deletes the row and a second remove is a domain rejection', async () => {
    const providers = assemble(await freshRoot())
    const created = await call(providers, '/.sage/memory', 'POST', {
      action: 'item-create', category: 'lessons', content: '表格偏好用 Excel 格式交付',
    })
    const { id } = await created.json() as { id: string }
    const removed = await call(providers, '/.sage/memory', 'POST', { action: 'item-remove', memoryId: id })
    expect((await removed.json() as Record<string, unknown>).state).toBe('saved')
    const again = await call(providers, '/.sage/memory', 'POST', { action: 'item-remove', memoryId: id })
    expect((await again.json() as Record<string, unknown>)).toMatchObject({ state: 'rejected', code: 'memory-not-found' })
  })

  it('rejects a malformed body with its own named 400', async () => {
    const response = await call(assemble(await freshRoot()), '/.sage/memory', 'POST', { action: 'item-create' })
    expect(response.status).toBe(400)
    const body = await response.json() as Record<string, unknown>
    expect(body.code).toBe('invalid-memory-request')
  })

  it('rejects an unknown action and an unknown key', async () => {
    const providers = assemble(await freshRoot())
    expect((await call(providers, '/.sage/memory', 'POST', { action: 'create', category: 'about-me', content: 'x' })).status).toBe(400)
    expect((await call(providers, '/.sage/memory', 'POST', { action: 'item-create', category: 'about-me', content: 'x', extra: 1 })).status).toBe(400)
    expect((await call(providers, '/.sage/memory', 'POST', { action: 'item-remove', memoryId: 'USR-12345678' })).status).toBe(400)
  })

  it('denies an unverified caller before the store is touched', async () => {
    const root = await freshRoot()
    const response = await call(assemble(root), '/.sage/memory', 'POST', {
      action: 'item-create', category: 'about-me', content: 'x',
    }, null)
    expect(response.status).toBe(403)
    const persisted = readMemoryStore(root)
    if (persisted.state === 'read') expect(persisted.items).toHaveLength(0)
  })

  it('answers its own named denial while the provider is absent', async () => {
    const response = await call(createUnavailableFirstService(null), '/.sage/memory', 'GET')
    expect(response.status).toBe(200)
    const body = await response.json() as Record<string, unknown>
    expect(body).toMatchObject({ code: 'memory-store-unavailable' })
  })
})
