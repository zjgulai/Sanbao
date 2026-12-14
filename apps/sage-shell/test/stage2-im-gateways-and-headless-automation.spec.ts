/**
 * Stage 2 commercial launch tests: multi-IM gateways, headless auto-dispatch & cold-boot
 * automation catch-up, plus packaged build-stamp Cloud Commerce URL resolution.
 */
import { createHmac } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { createAutomationWiring } from '../src/main/domain/automation-scheduler.js'
import { resolveCloudCommerceBaseUrl } from '../src/main/commerce/cloud-commerce-client.js'
import type { InboxChannelRecord } from '../src/main/inbox/inbox-channel-store.js'
import {
  createInboxPlatformProvider,
  sendPlatformMessageReply,
  type InboxPlatformFetch,
} from '../src/main/inbox/inbox-provider-platform.js'
import { createWecomWebhookReceiver } from '../src/main/inbox/inbox-provider-wecom-webhook.js'
import { createDomainAutomationWiring } from '../src/main/main-domain-wiring.js'
import { readArtifactBuildStamp } from '../src/main/shell/build-stamp.js'
import { ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'

const tempRoots: string[] = []
const tempStops: Array<() => Promise<void> | void> = []

const makeTempRoot = (prefix: string): string => {
  const root = mkdtempSync(join(tmpdir(), prefix))
  tempRoots.push(root)
  return root
}

const makeChannel = (
  overrides: Partial<InboxChannelRecord> & Pick<InboxChannelRecord, 'channelId' | 'type'>,
): InboxChannelRecord => ({
  source: 'platform',
  name: `test-${overrides.channelId}`,
  chatId: null,
  credentialsRef: `cred:${overrides.channelId}`,
  wakePolicy: 'inbox-only',
  deliveryMode: 'banner',
  status: 'armed',
  lastPollAt: null,
  lastError: null,
  createdAt: '2026-12-14T00:00:00.000Z',
  updatedAt: '2026-12-14T00:00:00.000Z',
  ...overrides,
})

afterEach(async () => {
  while (tempStops.length > 0) {
    const stop = tempStops.pop()!
    await stop()
  }
  while (tempRoots.length > 0) {
    rmSync(tempRoots.pop()!, { recursive: true, force: true })
  }
})

describe('Stage 2 commercial launch capabilities', () => {
  it('dispatches outbound replies across wecom (bot & appchat), dingtalk HMAC, and telegram', async () => {
    const requests: Array<{ url: string; body: unknown }> = []
    const fetchImpl: InboxPlatformFetch = async (url, init) => {
      const parsedBody = init?.body ? JSON.parse(init.body) : null
      requests.push({ url, body: parsedBody })
      if (url.includes('/gettoken?')) {
        return { ok: true, status: 200, json: async () => ({ errcode: 0, access_token: 'wecom-tok-1' }) }
      }
      if (url.includes('/appchat/send')) {
        return { ok: true, status: 200, json: async () => ({ errcode: 0, msgid: 'wc-app-1' }) }
      }
      if (url.includes('webhook/send?key=') || url.includes('oapi.dingtalk.com/robot/send')) {
        return { ok: true, status: 200, json: async () => ({ errcode: 0 }) }
      }
      if (url.includes('api.telegram.org/') && url.includes('/sendMessage')) {
        return { ok: true, status: 200, json: async () => ({ ok: true, result: { message_id: 901 } }) }
      }
      return { ok: false, status: 404, json: async () => ({}) }
    }

    const secrets: Record<string, string> = {
      'cred:wc-bot': JSON.stringify({ verifyKey: 'v-key-1', webhookKey: 'bot-key-123456' }),
      'cred:wc-app': JSON.stringify({ corpId: 'ww123', corpSecret: 'sec123', agentId: 10001 }),
      'cred:dt': JSON.stringify({ accessToken: 'dt-token-123456', secret: 'SEC-dingtalk-secret' }),
      'cred:tg': JSON.stringify({ botToken: '12345678:AAFakeBotToken1234567890abcd' }),
    }
    const resolveCredential = async (name: string) =>
      secrets[name] ? { state: 'resolved' as const, value: secrets[name] } : { state: 'missing' as const, code: 'credentials-missing' as const }

    const botRes = await sendPlatformMessageReply(
      { resolveCredential, fetchImpl },
      { channel: makeChannel({ channelId: 'wc-bot', type: 'wecom' }), externalId: 'ext-1', text: 'Bot reply' },
    )
    expect(botRes).toEqual({ ok: true, replyId: 'wecom-webhook-sent' })

    const appRes = await sendPlatformMessageReply(
      { resolveCredential, fetchImpl },
      { channel: makeChannel({ channelId: 'wc-app', type: 'wecom', chatId: 'group-99' }), externalId: 'ext-2', text: 'App reply' },
    )
    expect(appRes).toEqual({ ok: true, replyId: 'wc-app-1' })

    const dtRes = await sendPlatformMessageReply(
      { resolveCredential, fetchImpl, now: () => 1_700_000_000_000 },
      { channel: makeChannel({ channelId: 'dt', type: 'dingtalk' }), externalId: 'ext-3', text: 'DingTalk reply' },
    )
    expect(dtRes).toEqual({ ok: true, replyId: 'dingtalk-sent' })
    const dtReq = requests.find((entry) => entry.url.includes('oapi.dingtalk.com/robot/send'))!
    const expectedSign = createHmac('sha256', 'SEC-dingtalk-secret').update('1700000000000\nSEC-dingtalk-secret', 'utf8').digest('base64')
    expect(new URL(dtReq.url).searchParams.get('sign')).toBe(expectedSign)

    const tgRes = await sendPlatformMessageReply(
      { resolveCredential, fetchImpl },
      { channel: makeChannel({ channelId: 'tg', type: 'telegram' }), externalId: '-100123456:88', text: 'Telegram reply' },
    )
    expect(tgRes).toEqual({ ok: true, replyId: '901' })
    const tgReq = requests.find((entry) => entry.url.includes('/sendMessage'))!
    expect(tgReq.body).toEqual({ chat_id: -100123456, text: 'Telegram reply', reply_to_message_id: 88 })
  })

  it('polls Telegram getUpdates with offset cursor advancement', async () => {
    const requestedUrls: string[] = []
    let callIdx = 0
    const provider = createInboxPlatformProvider({
      resolveCredential: async () => ({
        state: 'resolved',
        value: JSON.stringify({ botToken: '12345678:AAFakeBotToken1234567890abcd' }),
      }),
      fetchImpl: async (url) => {
        requestedUrls.push(url)
        callIdx += 1
        if (callIdx === 1) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              result: [{
                update_id: 500,
                message: {
                  message_id: 42,
                  chat: { id: -100777, title: 'Ops Room' },
                  from: { username: 'alice' },
                  text: 'Check SKU margin',
                  date: 1_760_000_000,
                },
              }],
            }),
          }
        }
        return { ok: true, status: 200, json: async () => ({ ok: true, result: [] }) }
      },
    })

    const channel = makeChannel({ channelId: 'tg-poll', type: 'telegram', chatId: '-100777' })
    const first = await provider({ channel })
    expect(first.state).toBe('fetched')
    if (first.state === 'fetched') {
      expect(first.messages).toHaveLength(1)
      expect(first.messages[0]).toMatchObject({ externalId: '-100777:42', senderName: 'alice', text: 'Check SKU margin' })
    }
    const second = await provider({ channel })
    expect(second).toEqual({ state: 'fetched', messages: [] })
    expect(requestedUrls[0]).not.toContain('offset=')
    expect(requestedUrls[1]).toContain('offset=501')
  })

  it('verifies DingTalk webhook HMAC signature, rejects invalid sign, and dedupes replay', async () => {
    const received: Array<{ channelId: string; externalId: string; text: string }> = []
    const nowMs = 1_760_000_000_000
    const secret = 'SEC-dt-webhook-key'
    const receiver = createWecomWebhookReceiver({
      port: 0,
      now: () => nowMs,
      resolveChannel: (channelId) => channelId === 'dt-hook' ? { channelId, verifyKey: secret } : null,
      onMessage: (channelId, msg) => {
        received.push({ channelId, externalId: msg.externalId, text: msg.text })
      },
    })
    const port = await receiver.start()
    tempStops.push(() => receiver.stop())

    const payload = JSON.stringify({
      msgId: 'dt-msg-001',
      senderNick: 'Bob',
      text: { content: 'Trigger Q4 audit' },
      createAt: nowMs,
    })

    const badRes = await fetch(`http://127.0.0.1:${String(port)}/dingtalk/dt-hook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', timestamp: String(nowMs), sign: 'invalid-sign' },
      body: payload,
    })
    expect(badRes.status).toBe(401)
    expect(received).toHaveLength(0)

    const validSign = createHmac('sha256', secret).update(`${String(nowMs)}\n${secret}`, 'utf8').digest('base64')
    const okRes = await fetch(`http://127.0.0.1:${String(port)}/dingtalk/dt-hook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', timestamp: String(nowMs), sign: validSign },
      body: payload,
    })
    expect(okRes.status).toBe(200)
    expect(received).toEqual([{ channelId: 'dt-hook', externalId: 'dt-msg-001', text: 'Trigger Q4 audit' }])

    const replayRes = await fetch(`http://127.0.0.1:${String(port)}/dingtalk/dt-hook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', timestamp: String(nowMs), sign: validSign },
      body: payload,
    })
    expect(replayRes.status).toBe(200)
    expect(received).toHaveLength(1)
  })

  it('auto-dispatches workspace-scoped webhook triggers only when autoDispatch is true', async () => {
    const root = makeTempRoot('sage-autodispatch-')
    const homeDir = join(root, 'home')
    const sageRoot = join(root, 'sage-root')
    const workspaceDir = makeTempRoot('sage-autodispatch-ws-')
    mkdirSync(homeDir, { recursive: true })
    const paths = resolveSagePaths({ home: homeDir, root: sageRoot })
    ensureSageDirectoriesSync(paths)

    const dispatches: Array<{ workspaceRoot: string; text: string; agentPreset: string }> = []
    const wiring = createDomainAutomationWiring({
      paths,
      notify: () => {},
      callBridge: async () => ({ state: 'err', code: 'bridge-provider-unavailable', message: 'stub' }),
      runtimeEffective: () => ({
        kind: 'observed',
        defaultPresetId: 'sage-analyst',
        presets: [{ id: 'sage-analyst', isDefault: true }],
      }),
      listWorkspaces: () => ({
        source: 'workspace-follow',
        state: 'read',
        reason: null,
        entries: [{
          workspaceId: 'ws-main',
          path: workspaceDir,
          title: 'Main Workspace',
          sessionCount: 0,
          createdAt: '2026-12-14T00:00:00.000Z',
          updatedAt: '2026-12-14T00:00:00.000Z',
        }],
        capturedAt: '2026-12-14T00:00:00.000Z',
      }),
      send: async (input) => {
        dispatches.push({
          workspaceRoot: input.workspaceRoot,
          text: input.text,
          agentPreset: input.agentPreset,
        })
        return { state: 'accepted', sessionId: 'sess-headless-1' }
      },
    })
    tempStops.push(() => wiring.stop())

    const savedAuto = await wiring.providers.domainDecide({
      operation: 'source-save',
      sourceType: 'webhook',
      id: 'hook-auto',
      kind: 'github',
      secret: 'wh-secret-auto',
      workspaceId: 'ws-main',
      prompt: 'Auto triage release',
      enabled: true,
      autoDispatch: true,
    })
    expect(savedAuto.state).toBe('sources-saved')

    const savedManual = await wiring.providers.domainDecide({
      operation: 'source-save',
      sourceType: 'webhook',
      id: 'hook-manual',
      kind: 'github',
      secret: 'wh-secret-manual',
      workspaceId: 'ws-main',
      prompt: 'Manual review only',
      enabled: true,
    })
    expect(savedManual.state).toBe('sources-saved')

    let webhookUrlAuto = ''
    let webhookUrlManual = ''
    await vi.waitFor(() => {
      const status = wiring.providers.domain()
      expect(status.state).toBe('read')
      if (status.state !== 'read') return
      const autoSource = status.sources.find((entry) => entry.kind === 'webhook' && entry.sourceId === 'hook-auto')
      const manualSource = status.sources.find((entry) => entry.kind === 'webhook' && entry.sourceId === 'hook-manual')
      expect(autoSource?.kind === 'webhook' ? autoSource.endpointUrl : undefined).toBeTruthy()
      expect(manualSource?.kind === 'webhook' ? manualSource.endpointUrl : undefined).toBeTruthy()
      webhookUrlAuto = autoSource?.kind === 'webhook' ? autoSource.endpointUrl! : ''
      webhookUrlManual = manualSource?.kind === 'webhook' ? manualSource.endpointUrl! : ''
    })

    const sendSignedWebhook = async (url: string, secret: string, deliveryId: string) => {
      const body = JSON.stringify({ repository: { full_name: 'sage/desktop' }, action: 'opened' })
      const sig = `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`
      return fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-hub-signature-256': sig,
          'x-github-event': 'issues',
          'x-github-delivery': deliveryId,
        },
        body,
      })
    }

    expect((await sendSignedWebhook(webhookUrlAuto, 'wh-secret-auto', 'dlv-auto-1')).status).toBe(202)
    await vi.waitFor(() => {
      expect(dispatches).toHaveLength(1)
    })
    expect(dispatches[0]!.workspaceRoot).toBe(workspaceDir)
    expect(dispatches[0]!.text).toContain('Auto triage release')

    expect((await sendSignedWebhook(webhookUrlManual, 'wh-secret-manual', 'dlv-manual-1')).status).toBe(202)
    const domainAfter = wiring.providers.domain()
    expect(domainAfter.state).toBe('read')
    if (domainAfter.state === 'read') {
      const manualTicket = domainAfter.tickets.find((ticket) => ticket.instruction.includes('Manual review only'))
      expect(manualTicket?.state).toBe('pending')
    }
    expect(dispatches).toHaveLength(1)
  })

  it('catches up overdue run-once automation immediately on cold boot', async () => {
    const root = makeTempRoot('sage-coldboot-')
    const homeDir = join(root, 'home')
    const sageRoot = join(root, 'sage-root')
    mkdirSync(homeDir, { recursive: true })
    const paths = resolveSagePaths({ home: homeDir, root: sageRoot })
    ensureSageDirectoriesSync(paths)

    const wiringBoot1 = createAutomationWiring(paths, undefined, async () => ({ state: 'succeeded', summary: 'boot1' }))
    const created = wiringBoot1.providers.automationWrite({
      operation: 'save',
      definition: {
        name: 'Daily VOC Catch-up',
        schedule: { kind: 'minutes', everyMinutes: 60 },
        playbookRef: 'daily-voc',
        enabled: true,
        misfirePolicy: 'run-once',
      },
    })
    expect(created.state).toBe('saved')
    const ledger = wiringBoot1.store.read()!
    expect(ledger.definitions).toHaveLength(1)
    wiringBoot1.store.commit({
      definitions: [{ ...ledger.definitions[0]!, nextRunAt: '2020-01-01T00:00:00.000Z' }],
      runs: [],
    })
    wiringBoot1.stop()

    const executedPlaybooks: string[] = []
    const wiringBoot2 = createAutomationWiring(paths, undefined, async (playbookRef) => {
      executedPlaybooks.push(playbookRef)
      return { state: 'succeeded', summary: 'caught-up-on-boot' }
    })
    tempStops.push(() => wiringBoot2.stop())

    await vi.waitFor(() => {
      expect(executedPlaybooks).toEqual(['daily-voc'])
    })
  })

  it('resolves packaged Cloud Commerce URL from sage-build.json while ignoring env and blocking api.*.sagegogo.com', () => {
    const resDir = makeTempRoot('sage-build-stamp-res-')
    mkdirSync(resDir, { recursive: true })
    writeFileSync(
      join(resDir, 'sage-build.json'),
      JSON.stringify({
        schemaVersion: 4,
        product: {
          distribution: 'release',
          trialBuild: false,
          cloudCommerceBaseUrl: 'https://commerce.sagegogo.com/',
          cloudCommerceWebsiteUrl: 'https://sagegogo.com/',
          cloudStoreMcpUrl: 'https://store.sagegogo.com/mcp/v1',
        },
        signing: { mode: 'developer-id', notarized: true },
      }),
      'utf8',
    )

    const stamp = readArtifactBuildStamp(resDir)
    expect(stamp).toEqual({
      distribution: 'release',
      trialBuild: false,
      signingMode: 'developer-id',
      notarized: true,
      cloudCommerceBaseUrl: 'https://commerce.sagegogo.com/',
      cloudCommerceWebsiteUrl: 'https://sagegogo.com/',
      cloudStoreMcpUrl: 'https://store.sagegogo.com/mcp/v1',
    })

    expect(resolveCloudCommerceBaseUrl({
      isPackaged: true,
      env: { SAGE_CLOUD_COMMERCE_BASE_URL: 'https://evil-env.example.com' },
      buildStampBaseUrl: stamp?.cloudCommerceBaseUrl,
    })).toEqual({ ok: true, baseUrl: 'https://commerce.sagegogo.com' })

    expect(resolveCloudCommerceBaseUrl({
      isPackaged: true,
      env: { SAGE_CLOUD_COMMERCE_BASE_URL: 'https://dev-only.example.com' },
    })).toEqual({ ok: false, code: 'cloud-not-configured' })

    expect(resolveCloudCommerceBaseUrl({
      isPackaged: true,
      env: {},
      buildStampBaseUrl: 'https://api.commerce.sagegogo.com',
    })).toEqual({ ok: false, code: 'cloud-base-url-invalid' })
  })
})
