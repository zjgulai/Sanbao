/** Figma inbox-channel domain (S051/S052, DB-5): `/.sage/inbox/channels` —
 * device-local channel configuration behind local-system admission. Drives the REAL
 * runner through the REAL route with the REAL wiring so the round-trip is proven
 * end to end. Credential values never cross this route — only credentialsRef names. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { createKnowledgeAndCollaborationWiring } from '../src/main/main-collaboration-knowledge-wiring.js'
import { readInboxChannels } from '../src/main/inbox/inbox-channel-store.js'
import type { SagePaths } from '../src/profile/paths.js'

const caller = { correlation: 'inbox:one' } as const

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    await cleanup()
    cleanup = cleanups.pop()
  }
})

async function freshRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'sage-inbox-route-'))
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
    ...wiring.inboxWiring,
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

describe('inbox channel routes', () => {
  it('GET /.sage/inbox/channels answers an honest empty channel list on a fresh root', async () => {
    const response = await call(assemble(await freshRoot()), '/.sage/inbox/channels', 'GET')
    expect(response.status).toBe(200)
    const body = await response.json() as Record<string, unknown>
    expect(body.channels).toEqual([])
    expect(typeof body.capturedAt).toBe('string')
  })

  it('POST channel-create → GET → channel-update → channel-poll-record → channel-remove round-trips', async () => {
    const root = await freshRoot()
    const providers = assemble(root)

    const create = await call(providers, '/.sage/inbox/channels', 'POST', {
      action: 'channel-create', type: 'feishu', name: '产品群',
      credentialsRef: 'FEISHU_APP_CREDENTIAL', wakePolicy: { mode: 'poll', intervalSec: 300 },
      deliveryMode: 'digest',
    })
    const receipt = await create.json() as Record<string, unknown>
    expect(receipt.state).toBe('saved')
    const channelId = String(receipt.id)
    expect(channelId).toMatch(/^INB-[A-Z0-9]{8}$/u)

    const read1 = await call(providers, '/.sage/inbox/channels', 'GET')
    const body1 = await read1.json() as { channels: { channelId: string, type: string, credentialsRef: string | null, deliveryMode: string, wakePolicy: { mode: string, intervalSec: number } }[] }
    expect(body1.channels).toHaveLength(1)
    expect(body1.channels[0]?.type).toBe('feishu')
    expect(body1.channels[0]?.credentialsRef).toBe('FEISHU_APP_CREDENTIAL')
    expect(body1.channels[0]?.deliveryMode).toBe('digest')
    expect(body1.channels[0]?.wakePolicy).toEqual({ mode: 'poll', intervalSec: 300 })

    const update = await call(providers, '/.sage/inbox/channels', 'POST', {
      action: 'channel-update', channelId, status: 'paused', wakePolicy: { mode: 'poll', intervalSec: 600 },
      deliveryMode: 'realtime',
    })
    expect((await update.json() as Record<string, unknown>).state).toBe('saved')

    const poll = await call(providers, '/.sage/inbox/channels', 'POST', {
      action: 'channel-poll-record', channelId, ok: false, error: 'credentials-missing',
    })
    expect((await poll.json() as Record<string, unknown>).state).toBe('saved')

    const read2 = await call(providers, '/.sage/inbox/channels', 'GET')
    const body2 = await read2.json() as { channels: { status: string, lastError: string | null, deliveryMode: string, wakePolicy: { intervalSec: number } }[] }
    expect(body2.channels[0]?.status).toBe('error')
    expect(body2.channels[0]?.lastError).toBe('credentials-missing')
    expect(body2.channels[0]?.deliveryMode).toBe('realtime')
    expect(body2.channels[0]?.wakePolicy.intervalSec).toBe(600)

    const remove = await call(providers, '/.sage/inbox/channels', 'POST', { action: 'channel-remove', channelId })
    expect((await remove.json() as Record<string, unknown>).state).toBe('saved')
    const store = readInboxChannels(root)
    expect(store.state === 'read' && store.channels.length === 0).toBe(true)
  })

  it('rejects malformed bodies with invalid-inbox-request and writes nothing', async () => {
    const root = await freshRoot()
    const providers = assemble(root)
    for (const body of [
      '{not json',
      { action: 'channel-create', type: 'slack', name: 'x' },
      { action: 'channel-create', type: 'feishu' },
      { action: 'channel-create', type: 'feishu', name: 'x', wakePolicy: { mode: 'webhook', intervalSec: 300 } },
      { action: 'channel-create', type: 'feishu', name: 'x', wakePolicy: { mode: 'poll', intervalSec: 5 } },
      { action: 'channel-create', type: 'feishu', name: 'x', deliveryMode: 'loud' },
      { action: 'channel-update', channelId: 'INB-AAAAAAAA', deliveryMode: 'loud' },
      { action: 'channel-update', channelId: 'BAD' },
      { action: 'channel-remove' },
      { action: 'channel-poll-record', channelId: 'INB-AAAAAAAA' },
      { action: 'unknown' },
    ]) {
      const response = await call(providers, '/.sage/inbox/channels', 'POST', body)
      expect(response.status).toBe(400)
      const parsed = await response.json() as Record<string, unknown>
      expect(parsed.code).toBe('invalid-inbox-request')
    }
    const store = readInboxChannels(root)
    expect(store.state === 'read' && store.channels.length === 0).toBe(true)
  })

  it('channel-update on an unknown id answers the store rejection code', async () => {
    const providers = assemble(await freshRoot())
    const response = await call(providers, '/.sage/inbox/channels', 'POST', {
      action: 'channel-update', channelId: 'INB-AAAAAAAA', name: '不存在',
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ state: 'rejected', code: 'channel-not-found' })
  })

  it('answers the named unavailable code while the provider is absent', async () => {
    const response = await call(createUnavailableFirstService(null), '/.sage/inbox/channels', 'GET')
    expect(response.status).toBe(200)
    const body = await response.json() as Record<string, unknown>
    expect(body).toMatchObject({ code: 'inbox-channels-unavailable' })
  })
})
