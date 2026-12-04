/** ADR-0515: the platform inbox provider — Feishu poll adapter and the WeCom honest
 *  unavailable. Every acceptance line runs against injected fetch/resolver stubs: no
 *  network, no real credential. The secret value appears only inside stub returns and is
 *  asserted absent from every outcome. */
import { describe, expect, it, vi } from 'vitest'

import type { InboxChannelRecord } from '../src/main/inbox/inbox-channel-store.js'
import { createInboxPlatformProvider } from '../src/main/inbox/inbox-provider-platform.js'
import type { InboxPlatformFetch, InboxPlatformFetchResponse } from '../src/main/inbox/inbox-provider-platform.js'
import type { CredentialResolveOutcome } from '../src/main/authority/instance-credential.js'

const SECRET_JSON = JSON.stringify({ appId: 'cli_testapp', appSecret: 'sec_retSECRET' })

const channel = (over: Partial<InboxChannelRecord> = {}): InboxChannelRecord => ({
  channelId: 'INB-FEISHU01',
  type: 'feishu',
  source: 'platform',
  name: '产品群',
  chatId: 'oc_chat001',
  credentialsRef: 'FEISHU_APP_CREDENTIAL',
  wakePolicy: { mode: 'poll', intervalSec: 30 },
  deliveryMode: 'silent',
  status: 'active',
  lastPollAt: null,
  lastError: null,
  createdAt: '2026-11-21T00:00:00.000Z',
  updatedAt: '2026-11-21T00:00:00.000Z',
  ...over,
})

const json = (body: unknown, ok = true): InboxPlatformFetchResponse => ({ ok, json: async () => body })

const TOKEN_BODY = { code: 0, tenant_access_token: 't-abc', expire: 7200 }
const msg = (id: string, text: string, over: Record<string, unknown> = {}) => ({
  message_id: id,
  msg_type: 'text',
  create_time: '1764268800000',
  sender: { id: 'ou_sender1' },
  body: { content: JSON.stringify({ text }) },
  ...over,
})
const LIST_BODY = (items: readonly unknown[]) => ({ code: 0, data: { items } })

function harness(opts: {
  readonly resolve?: CredentialResolveOutcome
  readonly fetchImpl?: InboxPlatformFetch
  readonly now?: () => number
} = {}) {
  const resolveCredential = vi.fn(async (_name: string): Promise<CredentialResolveOutcome> =>
    opts.resolve ?? { state: 'resolved', value: SECRET_JSON })
  const provider = createInboxPlatformProvider({
    resolveCredential,
    ...(opts.fetchImpl === undefined ? {} : { fetchImpl: opts.fetchImpl }),
    ...(opts.now === undefined ? {} : { now: opts.now }),
  })
  return { provider, resolveCredential }
}

/** Routes fetch calls by URL: token endpoint vs message list. */
function feishuFetch(handlers: {
  readonly token?: () => Promise<InboxPlatformFetchResponse> | InboxPlatformFetchResponse
  readonly list?: (call: number) => Promise<InboxPlatformFetchResponse> | InboxPlatformFetchResponse
}): { fetchImpl: InboxPlatformFetch, calls: string[] } {
  const calls: string[] = []
  let listCalls = 0
  const fetchImpl: InboxPlatformFetch = async (url) => {
    calls.push(url)
    if (url.includes('/auth/v3/tenant_access_token')) {
      return handlers.token !== undefined ? handlers.token() : json(TOKEN_BODY)
    }
    listCalls += 1
    return handlers.list !== undefined ? handlers.list(listCalls) : json(LIST_BODY([]))
  }
  return { fetchImpl, calls }
}

describe('ADR-0515: platform provider routing', () => {
  it('keeps wecom on the named not-wired answer — no honest poll API exists', async () => {
    const { provider, resolveCredential } = harness()
    await expect(provider({ channel: channel({ type: 'wecom' }), credentialsRef: 'WECOM_APP_CREDENTIAL' }))
      .resolves.toEqual({ state: 'unavailable', code: 'inbox-provider-not-wired' })
    expect(resolveCredential).not.toHaveBeenCalled()
  })

  it('names a missing chatId instead of polling nothing', async () => {
    const { provider } = harness()
    await expect(provider({ channel: channel({ chatId: null }), credentialsRef: 'FEISHU_APP_CREDENTIAL' }))
      .resolves.toEqual({ state: 'unavailable', code: 'inbox-channel-config-incomplete' })
  })

  it('names a missing credentialsRef without resolving', async () => {
    const { provider, resolveCredential } = harness()
    await expect(provider({ channel: channel({ credentialsRef: null }), credentialsRef: null }))
      .resolves.toEqual({ state: 'unavailable', code: 'credentials-missing' })
    expect(resolveCredential).not.toHaveBeenCalled()
  })

  it('passes the resolver refusal code through — a non-platform name can never resolve', async () => {
    const { provider } = harness({ resolve: { state: 'refused', code: 'credential-name-refused' } })
    await expect(provider({ channel: channel({ credentialsRef: 'DEEPSEEK_API_KEY' }), credentialsRef: 'DEEPSEEK_API_KEY' }))
      .resolves.toEqual({ state: 'unavailable', code: 'credential-name-refused' })
  })

  it('names a malformed credential value', async () => {
    for (const value of ['not-json', '{}', '{"appId":"a"}', '{"appId":"","appSecret":"s"}']) {
      const { provider } = harness({ resolve: { state: 'resolved', value } })
      await expect(provider({ channel: channel(), credentialsRef: 'FEISHU_APP_CREDENTIAL' }))
        .resolves.toEqual({ state: 'unavailable', code: 'inbox-credential-malformed' })
    }
  })
})

describe('ADR-0515: feishu fetch lifecycle', () => {
  it('fetches token then maps items onto the inbound grammar', async () => {
    const { fetchImpl, calls } = feishuFetch({
      list: () => json(LIST_BODY([
        msg('om_1', '你好', { create_time: '1764268800000' }),
        msg('om_2', '', { msg_type: 'image', body: { content: '{}' } }),
      ])),
    })
    const { provider } = harness({ fetchImpl })
    const fetched = await provider({ channel: channel(), credentialsRef: 'FEISHU_APP_CREDENTIAL' })
    expect(calls[0]).toContain('/auth/v3/tenant_access_token/internal')
    expect(calls[1]).toContain('container_id_type=chat')
    expect(calls[1]).toContain('container_id=oc_chat001')
    expect(fetched).toEqual({
      state: 'fetched',
      messages: [
        { externalId: 'om_1', senderName: 'ou_sender1', text: '你好', receivedAt: '2025-11-27T18:40:00.000Z' },
        { externalId: 'om_2', senderName: 'ou_sender1', text: '[image]', receivedAt: '2025-11-27T18:40:00.000Z' },
      ],
    })
    // The secret crosses only inside the stubbed resolve; no outcome carries it.
    expect(JSON.stringify(fetched)).not.toContain('sec_retSECRET')
  })

  it('caches the derived token across polls — one auth call for two fetches', async () => {
    const { fetchImpl, calls } = feishuFetch({})
    const { provider } = harness({ fetchImpl })
    await provider({ channel: channel(), credentialsRef: 'FEISHU_APP_CREDENTIAL' })
    await provider({ channel: channel(), credentialsRef: 'FEISHU_APP_CREDENTIAL' })
    expect(calls.filter((url) => url.includes('tenant_access_token'))).toHaveLength(1)
    expect(calls.filter((url) => url.includes('/im/v1/messages'))).toHaveLength(2)
  })

  it('refreshes the token once and retries when the message API refuses', async () => {
    const { fetchImpl, calls } = feishuFetch({
      list: (call) => call === 1 ? json({ code: 99991663, msg: 'token expired' }) : json(LIST_BODY([msg('om_9', '回来了')])),
    })
    const { provider } = harness({ fetchImpl })
    const fetched = await provider({ channel: channel(), credentialsRef: 'FEISHU_APP_CREDENTIAL' })
    expect(fetched.state).toBe('fetched')
    expect(calls.filter((url) => url.includes('tenant_access_token'))).toHaveLength(2)
  })

  it('names auth failure when the token endpoint refuses', async () => {
    const { fetchImpl } = feishuFetch({ token: () => json({ code: 10003, msg: 'app not found' }) })
    const { provider } = harness({ fetchImpl })
    await expect(provider({ channel: channel(), credentialsRef: 'FEISHU_APP_CREDENTIAL' }))
      .resolves.toEqual({ state: 'unavailable', code: 'inbox-provider-auth-failed' })
  })

  it('names api failure after the bounded retry is exhausted', async () => {
    const { fetchImpl } = feishuFetch({ list: () => json({ code: 230001, msg: 'no permission' }) })
    const { provider } = harness({ fetchImpl })
    await expect(provider({ channel: channel(), credentialsRef: 'FEISHU_APP_CREDENTIAL' }))
      .resolves.toEqual({ state: 'unavailable', code: 'inbox-provider-api-failed' })
  })

  it('names http failure on transport errors', async () => {
    const fetchImpl: InboxPlatformFetch = async (url) => {
      if (url.includes('tenant_access_token')) return json(TOKEN_BODY)
      throw new Error('socket hang up')
    }
    const { provider } = harness({ fetchImpl })
    await expect(provider({ channel: channel(), credentialsRef: 'FEISHU_APP_CREDENTIAL' }))
      .resolves.toEqual({ state: 'unavailable', code: 'inbox-provider-http-failed' })
  })

  it('names response-invalid on a malformed message list', async () => {
    const { fetchImpl } = feishuFetch({ list: () => json({ code: 0, data: { items: 'nope' } }) })
    const { provider } = harness({ fetchImpl })
    await expect(provider({ channel: channel(), credentialsRef: 'FEISHU_APP_CREDENTIAL' }))
      .resolves.toEqual({ state: 'unavailable', code: 'inbox-provider-response-invalid' })
  })

  it('names response-invalid when one item breaks the inbound grammar', async () => {
    const { fetchImpl } = feishuFetch({ list: () => json(LIST_BODY([msg('om_1', 'ok'), { bad: true }])) })
    const { provider } = harness({ fetchImpl })
    await expect(provider({ channel: channel(), credentialsRef: 'FEISHU_APP_CREDENTIAL' }))
      .resolves.toEqual({ state: 'unavailable', code: 'inbox-provider-response-invalid' })
  })

  it('truncates over-long text with a marked prefix instead of dropping the message', async () => {
    const long = '字'.repeat(2100)
    const { fetchImpl } = feishuFetch({ list: () => json(LIST_BODY([msg('om_long', long)])) })
    const { provider } = harness({ fetchImpl })
    const fetched = await provider({ channel: channel(), credentialsRef: 'FEISHU_APP_CREDENTIAL' })
    expect(fetched.state).toBe('fetched')
    if (fetched.state === 'fetched') {
      expect(fetched.messages[0]?.text).toHaveLength(2000)
      expect(fetched.messages[0]?.text.endsWith('…')).toBe(true)
    }
  })
})
