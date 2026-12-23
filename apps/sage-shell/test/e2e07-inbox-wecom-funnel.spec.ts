/** @vitest-environment node */
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { mutateInboxChannels, readInboxChannels, type InboxChannelType } from '../src/main/inbox/inbox-channel-store.js'
import { readInboxMessages } from '../src/main/inbox/inbox-message-store.js'
import { createKnowledgeAndCollaborationWiring } from '../src/main/main-collaboration-knowledge-wiring.js'
import { createInboxWiring } from '../src/main/main-inbox-wiring.js'
import type { SagePaths } from '../src/profile/paths.js'

const roots: string[] = []
const stops: Array<() => Promise<void> | void> = []

function freshRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'sage-e2e07-'))
  roots.push(dir)
  return dir
}

function signWecomSha1(token: string, timestamp: string, nonce: string, encrypt?: string): string {
  const items = encrypt !== undefined && encrypt !== '' ? [token, timestamp, nonce, encrypt] : [token, timestamp, nonce]
  return createHash('sha1').update(items.sort().join(''), 'utf8').digest('hex')
}

afterEach(async () => {
  for (const stop of stops.splice(0).reverse()) await stop()
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('E2E-07 inbox WeCom loopback webhook, linkedDraftId, and channel wiring', () => {
  it('delivers inbound WeCom webhook messages into ledger without inbox-provider-not-wired and exposes webhookEndpoint', async () => {
    const dir = freshRoot()
    const delivered: Array<{ title: string; body: string }> = []
    const verifyKey = 'e2e07-wecom-verify-secret'

    const created = mutateInboxChannels(dir, {
      kind: 'channel-create',
      type: 'wecom',
      source: 'platform',
      name: '企微实时回调',
      credentialsRef: 'WECOM_APP_CREDENTIAL',
      deliveryMode: 'realtime',
    })
    expect(created.state).toBe('saved')
    if (created.state !== 'saved') throw new Error('unreachable')
    const channelId = created.id

    const channelsBefore = readInboxChannels(dir)
    expect(channelsBefore.state).toBe('read')
    if (channelsBefore.state !== 'read') throw new Error('unreachable')
    expect(channelsBefore.channels[0]?.wakePolicy).toEqual({ mode: 'webhook', intervalSec: 300 })

    const inboxPoller = createInboxWiring({
      root: dir,
      credentialPresence: async () => 'configured',
      resolveCredential: async (name) => (
        name === 'WECOM_APP_CREDENTIAL'
          ? { state: 'resolved', value: JSON.stringify({ verifyKey }) }
          : { state: 'refused', code: 'unknown' }
      ),
      deliver: (input) => { delivered.push({ title: input.title, body: input.body }) },
      messageDeps: {
        knownChannel: (id): InboxChannelType | null => {
          const cur = readInboxChannels(dir)
          return cur.state === 'read' ? cur.channels.find((c) => c.channelId === id)?.type ?? null : null
        },
        knownMatter: () => false,
      },
    })
    stops.push(() => inboxPoller.stop())
    const port = await inboxPoller.startWebhook()
    expect(port).toBeGreaterThan(0)

    const wiring = createKnowledgeAndCollaborationWiring({ root: dir } as SagePaths)
    wiring.bindInboxWebhookPort(() => inboxPoller.webhookPort())
    const readSnapshot = wiring.inboxWiring.inboxChannelsStoreRead()
    expect(readSnapshot?.channels[0]?.webhookEndpoint).toBe(`http://127.0.0.1:${String(port)}/wecom/${channelId}`)

    const ts = String(Math.floor(Date.now() / 1000))
    const nonce = 'nonce-1'
    const echoSig = signWecomSha1(verifyKey, ts, nonce, 'ECHO_VALID')
    const challengeRes = await fetch(
      `http://127.0.0.1:${String(port)}/wecom/${channelId}?msg_signature=${echoSig}&timestamp=${ts}&nonce=${nonce}&echostr=ECHO_VALID`,
    )
    expect(challengeRes.status).toBe(200)
    expect(await challengeRes.text()).toBe('ECHO_VALID')

    const postXml = '<xml><MsgId>wm-e2e07-1</MsgId><FromUserName><![CDATA[ZhangSan]]></FromUserName><Content><![CDATA[华东库存预警请核查]]></Content><CreateTime>1764650005</CreateTime></xml>'
    const postSig = signWecomSha1(verifyKey, ts, nonce)
    const deliverRes = await fetch(
      `http://127.0.0.1:${String(port)}/wecom/${channelId}?signature=${postSig}&timestamp=${ts}&nonce=${nonce}`,
      { method: 'POST', headers: { 'content-type': 'application/xml' }, body: postXml },
    )
    expect(deliverRes.status).toBe(200)

    const msgs = readInboxMessages(dir)
    expect(msgs.state).toBe('read')
    if (msgs.state !== 'read') throw new Error('unreachable')
    expect(msgs.messages).toHaveLength(1)
    expect(msgs.messages[0]?.text).toBe('华东库存预警请核查')
    expect(delivered).toHaveLength(1)

    // Persistent dedup: a fresh receiver process accepts the same externalId with 200 but
    // inbox/messages.json keeps one record and no duplicate arrival is delivered.
    inboxPoller.stop()
    const restartedPort = await inboxPoller.startWebhook()
    expect(restartedPort).toBeGreaterThan(0)
    const replayTs = String(Math.floor(Date.now() / 1000))
    const replayNonce = 'nonce-replay'
    const replaySig = signWecomSha1(verifyKey, replayTs, replayNonce)
    const replayRes = await fetch(
      `http://127.0.0.1:${String(restartedPort)}/wecom/${channelId}?signature=${replaySig}&timestamp=${replayTs}&nonce=${replayNonce}`,
      { method: 'POST', headers: { 'content-type': 'application/xml' }, body: postXml },
    )
    expect(replayRes.status).toBe(200)
    const msgsAfterReplay = readInboxMessages(dir)
    expect(msgsAfterReplay.state).toBe('read')
    if (msgsAfterReplay.state !== 'read') throw new Error('unreachable')
    expect(msgsAfterReplay.messages).toHaveLength(1)
    expect(delivered).toHaveLength(1)

    const channelsAfter = readInboxChannels(dir)
    expect(channelsAfter.state).toBe('read')
    if (channelsAfter.state !== 'read') throw new Error('unreachable')
    expect(channelsAfter.channels[0]?.status).toBe('active')
    expect(channelsAfter.channels[0]?.lastError).toBeNull()
    expect(channelsAfter.channels[0]?.lastPollAt).not.toBeNull()
  })

  it('persists linkedDraftId over POST /.sage/inbox/messages while still refusing Feishu webhook channels', async () => {
    const dir = freshRoot()
    const wiring = createKnowledgeAndCollaborationWiring({ root: dir } as SagePaths)
    const { mutateInboxMessages } = await import('../src/main/inbox/inbox-message-store.js')
    const caller = { correlation: 'e2e07:route' } as const
    const providers = createSageAppServiceProviders({
      viewState: { status: 'ready', message: 'ok', retryable: false },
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
        const r = readInboxMessages(dir)
        return r.state === 'read' ? r : undefined
      },
      inboxMessagesStoreWrite: (req) => mutateInboxMessages(dir, req, {
        knownChannel: (id) => {
          const ch = readInboxChannels(dir)
          return ch.state === 'read' ? ch.channels.find((c) => c.channelId === id)?.type ?? null : null
        },
        knownMatter: () => true,
      }),
    })

    const feishuWebhook = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/inbox/channels', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'channel-create', type: 'feishu', name: 'bad', wakePolicy: { mode: 'webhook', intervalSec: 300 } }),
      }),
      { callerBinding: caller, providers },
    )
    expect(feishuWebhook.status).toBe(400)

    const chCreate = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/inbox/channels', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'channel-create', type: 'wecom', source: 'platform', name: '企微群', credentialsRef: 'WECOM_APP_CREDENTIAL' }),
      }),
      { callerBinding: caller, providers },
    )
    const chId = String(((await chCreate.json()) as { id: string }).id)

    const msgCreate = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/inbox/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'message-record',
          channelId: chId,
          channelType: 'wecom',
          externalId: 'ext-draft-1',
          senderName: '陈敏',
          text: '请生成 Q4 补货计划',
        }),
      }),
      { callerBinding: caller, providers },
    )
    const msgId = String(((await msgCreate.json()) as { id: string }).id)

    const updateRes = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/inbox/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'message-update',
          messageId: msgId,
          linkedDraftId: 'draft:e2e07-99',
        }),
      }),
      { callerBinding: caller, providers },
    )
    expect(updateRes.status).toBe(200)
    expect(await updateRes.json()).toMatchObject({ state: 'saved', entity: 'message', id: msgId })

    const readAfter = await (await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/inbox/messages', { method: 'GET' }),
      { callerBinding: caller, providers },
    )).json() as { messages: Array<{ linkedDraftId?: string | null }> }
    expect(readAfter.messages[0]?.linkedDraftId).toBe('draft:e2e07-99')
  })
})
