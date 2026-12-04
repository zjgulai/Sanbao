/** Figma inbox-message domain (S047–S053, DB-7): `/.sage/inbox/messages` — the inbound
 * ledger behind local-system admission. Drives the REAL runner through the REAL route with
 * the REAL store so record/dedupe/read-marker/link round-trips are proven end to end.
 * The channel side rides the real channels route; matter refs validate against a fixed set. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { createKnowledgeAndCollaborationWiring } from '../src/main/main-collaboration-knowledge-wiring.js'
import { readInboxChannels } from '../src/main/inbox/inbox-channel-store.js'
import { mutateInboxMessages, readInboxMessages } from '../src/main/inbox/inbox-message-store.js'
import type { SagePaths } from '../src/profile/paths.js'

const caller = { correlation: 'inbox-msg:one' } as const
const MATTERS = new Set(['MAT-1'])

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    await cleanup()
    cleanup = cleanups.pop()
  }
})

async function freshRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'sage-inbox-msg-route-'))
  cleanups.push(() => rm(root, { recursive: true, force: true }))
  return root
}

function assemble(root: string): ReturnType<typeof createUnavailableFirstService> {
  const wiring = createKnowledgeAndCollaborationWiring({ root } as SagePaths)
  const messageDeps = {
    knownChannel: (channelId: string) => {
      const channels = readInboxChannels(root)
      if (channels.state !== 'read') return null
      return channels.channels.find((channel) => channel.channelId === channelId)?.type ?? null
    },
    knownMatter: (matterRef: string) => MATTERS.has(matterRef),
  }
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
    inboxMessagesStoreRead: () => {
      const store = readInboxMessages(root)
      return store.state === 'read' ? store : undefined
    },
    inboxMessagesStoreWrite: (request: Parameters<typeof mutateInboxMessages>[1]) => {
      const outcome = mutateInboxMessages(root, request, messageDeps)
      return outcome.state === 'unavailable' ? undefined : outcome
    },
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

async function createChannel(providers: ReturnType<typeof createUnavailableFirstService>): Promise<string> {
  const response = await call(providers, '/.sage/inbox/channels', 'POST', {
    action: 'channel-create', type: 'feishu', name: '产品群',
    credentialsRef: 'FEISHU_APP_CREDENTIAL', wakePolicy: { mode: 'poll', intervalSec: 300 },
  })
  const receipt = await response.json() as Record<string, unknown>
  expect(receipt.state).toBe('saved')
  return String(receipt.id)
}

describe('inbox message routes', () => {
  it('GET answers an honest empty ledger on a fresh root', async () => {
    const response = await call(assemble(await freshRoot()), '/.sage/inbox/messages', 'GET')
    expect(response.status).toBe(200)
    const body = await response.json() as Record<string, unknown>
    expect(body.messages).toEqual([])
    expect(typeof body.capturedAt).toBe('string')
  })

  it('message-record → dedupe → message-read → message-update(link) → message-remove round-trips', async () => {
    const root = await freshRoot()
    const providers = assemble(root)
    const channelId = await createChannel(providers)

    const record = await call(providers, '/.sage/inbox/messages', 'POST', {
      action: 'message-record', channelId, channelType: 'feishu',
      externalId: 'om-msg-001', senderName: 'Lillian Li', text: 'Stecker wird heiß',
    })
    const saved = await record.json() as Record<string, unknown>
    expect(saved.state).toBe('saved')
    expect(saved.deduplicated).toBe(false)
    const messageId = String(saved.id)
    expect(messageId).toMatch(/^MSG-[A-Z0-9]{8}$/u)

    // Same (channelId, externalId) dedupes to the same record.
    const dupe = await call(providers, '/.sage/inbox/messages', 'POST', {
      action: 'message-record', channelId, channelType: 'feishu',
      externalId: 'om-msg-001', senderName: 'Lillian Li', text: 'Stecker wird heiß',
    })
    const dupeBody = await dupe.json() as Record<string, unknown>
    expect(dupeBody.deduplicated).toBe(true)
    expect(dupeBody.id).toBe(messageId)

    const list1 = await call(providers, '/.sage/inbox/messages', 'GET')
    const body1 = await list1.json() as { messages: { messageId: string, readAt: string | null, matterRef: string | null }[] }
    expect(body1.messages).toHaveLength(1)
    expect(body1.messages[0]?.readAt).toBeNull()

    const markRead = await call(providers, '/.sage/inbox/messages', 'POST', { action: 'message-read', messageId })
    expect((await markRead.json() as Record<string, unknown>).state).toBe('saved')

    const link = await call(providers, '/.sage/inbox/messages', 'POST', {
      action: 'message-update', messageId, matterRef: 'MAT-1', assignee: 'Lillian Li',
      delegatedFrom: 'Wang Min', handoverNote: '已离职交接',
    })
    expect((await link.json() as Record<string, unknown>).state).toBe('saved')

    const badMatter = await call(providers, '/.sage/inbox/messages', 'POST', {
      action: 'message-update', messageId, matterRef: 'MAT-404',
    })
    expect((await badMatter.json() as Record<string, unknown>).state).toBe('rejected')

    const list2 = await call(providers, '/.sage/inbox/messages', 'GET')
    const body2 = await list2.json() as { messages: { readAt: string | null, matterRef: string | null, assignee: string | null, delegatedFrom: string | null }[] }
    const stored = body2.messages[0]
    expect(stored?.readAt).not.toBeNull()
    expect(stored?.matterRef).toBe('MAT-1')
    expect(stored?.assignee).toBe('Lillian Li')
    expect(stored?.delegatedFrom).toBe('Wang Min')

    const remove = await call(providers, '/.sage/inbox/messages', 'POST', { action: 'message-remove', messageId })
    expect((await remove.json() as Record<string, unknown>).state).toBe('saved')
    const store = readInboxMessages(root)
    expect(store.state === 'read' && store.messages.length === 0).toBe(true)
  })

  it('rejects malformed bodies with invalid-inbox-request and writes nothing', async () => {
    const root = await freshRoot()
    const providers = assemble(root)
    const channelId = await createChannel(providers)
    for (const body of [
      '{not json',
      { action: 'message-record', channelId, channelType: 'slack', externalId: 'e', senderName: 's', text: 't' },
      { action: 'message-read', messageId: 'BAD' },
      { action: 'message-update', messageId: 'MSG-AAAAAAAA' },
      { action: 'message-update', messageId: 'MSG-AAAAAAAA', assignee: 42 },
      { action: 'message-remove' },
      { action: 'unknown' },
    ]) {
      const response = await call(providers, '/.sage/inbox/messages', 'POST', body)
      expect(response.status).toBe(400)
      const parsed = await response.json() as Record<string, unknown>
      expect(parsed.code).toBe('invalid-inbox-request')
    }
    // A well-formed record on a channel that does not exist parses fine — the store
    // answers the named rejection, not a transport error.
    const ghost = await call(providers, '/.sage/inbox/messages', 'POST', {
      action: 'message-record', channelId: 'INB-CCCCCCCC', channelType: 'feishu',
      externalId: 'e', senderName: 's', text: 't',
    })
    expect(ghost.status).toBe(200)
    const ghostBody = await ghost.json() as Record<string, unknown>
    expect(ghostBody.state).toBe('rejected')
    expect(ghostBody.code).toBe('channel-not-found')
    const store = readInboxMessages(root)
    expect(store.state === 'read' && store.messages.length === 0).toBe(true)
  })

  it('refuses the write path without a caller binding', async () => {
    const providers = assemble(await freshRoot())
    const response = await call(providers, '/.sage/inbox/messages', 'POST',
      { action: 'message-read', messageId: 'MSG-AAAAAAAA' }, null)
    expect(response.status).toBe(403)
  })
})
