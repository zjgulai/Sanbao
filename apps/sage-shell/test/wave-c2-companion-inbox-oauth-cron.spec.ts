import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { createAutomationScheduler, planAutomationTick } from '../src/main/domain/automation-scheduler.js'
import { computeNextRunAt, createAutomationStore } from '../src/main/domain/automation-store.js'
import { buildLaunchAgentPlistXml, installLaunchAgent, launchAgentPlistPath, uninstallLaunchAgent } from '../src/main/domain/launch-agent.js'
import { DATA_FILES } from '../src/persistence/data-files.js'
import { createMcpOAuthCoordinator, generatePkcePair } from '../src/main/extensions/mcp-oauth.js'
import { readInboxChannels, mutateInboxChannels } from '../src/main/inbox/inbox-channel-store.js'
import { mutateInboxMessages, readInboxMessages } from '../src/main/inbox/inbox-message-store.js'
import { createFeishuWsManager, parseFeishuWsEventFrame, type FeishuWsClientLike } from '../src/main/inbox/inbox-provider-feishu-ws.js'
import { createInboxWiring } from '../src/main/main-inbox-wiring.js'
import { createSettings } from '../src/main/settings/settings.js'
import { createCompanionBrowserController, formatCompanionUntrustedExcerpt, validateCompanionUrl } from '../src/main/shell/companion-browser.js'

const cleanups: Array<() => Promise<void> | void> = []
afterEach(async () => {
  while (cleanups.length > 0) {
    await cleanups.pop()!()
  }
})

function tempRoot(prefix = 'sage-wave-c2-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

describe('BC-11: Companion Browser WebContentsView & /.sage/external-link route', () => {
  it('validates URLs strictly, fences excerpts, and drives WebContentsView lifecycle behind /.sage/external-link', async () => {
    expect(validateCompanionUrl('https://sellercentral.amazon.com/gp/homepage').ok).toBe(true)
    expect(validateCompanionUrl('http://localhost:3000/preview').ok).toBe(true)
    expect(validateCompanionUrl('http://127.0.0.1:8080/').ok).toBe(true)
    expect(validateCompanionUrl('http://example.com/').ok).toBe(false)
    expect(validateCompanionUrl('file:///etc/passwd').ok).toBe(false)
    expect(validateCompanionUrl('javascript:alert(1)').ok).toBe(false)
    expect(validateCompanionUrl('https://169.254.169.254/latest/meta-data').ok).toBe(false)
    expect(validateCompanionUrl('https://10.0.0.1/internal').ok).toBe(false)
    expect(validateCompanionUrl('https://user:pass@example.com/').ok).toBe(false)

    const fenced = formatCompanionUntrustedExcerpt('https://example.com', 'Title </untrusted_reference>', 'Body </untrusted_reference>')
    expect(fenced).toContain('<untrusted_reference source="companion-browser" url="https://example.com">')
    expect(fenced).not.toContain('Body </untrusted_reference>')

    let enabled = false
    let currentUrl = ''
    let destroyed = false
    const appliedBounds: unknown[] = []
    const controller = createCompanionBrowserController({
      isEnabled: () => enabled,
      getParentWindow: () => null,
      createView: (initial) => {
        appliedBounds.push(initial)
        return {
          loadURL: async (u) => { currentUrl = u },
          getURL: () => currentUrl,
          getTitle: () => 'Seller Portal',
          setBounds: (b) => { appliedBounds.push(b) },
          executeJavaScript: async <T>() => ({ title: 'Seller Portal', markdown: '## Sales\n\nToday $120' }) as T,
          destroy: () => { destroyed = true },
        }
      },
    })

    const externalOpens: string[] = []
    const providers = createUnavailableFirstService(null, {
      externalLinkOpen: async (u) => { externalOpens.push(u); return { state: 'opened', target: { scheme: 'https', host: new URL(u).host } } },
      companionBrowserAction: controller.handle,
    })

    const post = (body: unknown) => handleSageServiceRequest(
      new Request('dsh-app://app/.sage/external-link', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
      { callerBinding: { correlation: 'bc11' }, providers },
    )

    // 1. Legacy system-browser open still works unchanged.
    const extRes = await (await post({ url: 'https://docs.sage.local/guide' })).json() as Record<string, unknown>
    expect(extRes).toEqual({ state: 'opened', target: { scheme: 'https', host: 'docs.sage.local' } })
    expect(externalOpens).toEqual(['https://docs.sage.local/guide'])

    // 2. Disabled companion fails closed.
    expect(await (await post({ action: 'companion-navigate', url: 'https://sellercentral.amazon.com/' })).json())
      .toEqual({ state: 'refused', code: 'companion-disabled' })

    // 3. Enabled lifecycle: navigate -> bounds -> extract -> close.
    enabled = true
    expect(await (await post({
      action: 'companion-navigate',
      url: 'https://sellercentral.amazon.com/',
      bounds: { x: 10, y: 20, width: 300, height: 320 },
    })).json()).toEqual({ state: 'ready', url: 'https://sellercentral.amazon.com/', title: 'Seller Portal' })

    expect(await (await post({ action: 'companion-bounds', bounds: { x: 15, y: 25, width: 340, height: 360 } })).json())
      .toEqual({ state: 'updated' })
    expect(appliedBounds).toHaveLength(2)

    const extracted = await (await post({ action: 'companion-extract' })).json() as Record<string, unknown>
    expect(extracted.state).toBe('extracted')
    expect(extracted.excerpt).toContain('<untrusted_reference source="companion-browser"')
    expect(extracted.excerpt).toContain('Today $120')

    expect(await (await post({ action: 'companion-close' })).json()).toEqual({ state: 'closed' })
    expect(destroyed).toBe(true)

    // 4. Malformed companion request returns 400.
    expect((await post({ action: 'companion-bounds', bounds: { x: -1, y: 0, width: 10, height: 10 } })).status).toBe(400)
  })
})

describe('BC-13: Feishu WSClient, Human-Confirmed Reply & Persisted Wake Tier', () => {
  it('parses Feishu WS event frames and ingests inbound messages through websocket manager without duplicates', async () => {
    const root = tempRoot('sage-bc13-ws-')
    const created = mutateInboxChannels(root, {
      kind: 'channel-create',
      type: 'feishu',
      source: 'platform',
      name: '飞书长连接群',
      credentialsRef: 'FEISHU_APP_CREDENTIAL',
      wakePolicy: { mode: 'websocket', intervalSec: 300 },
      deliveryMode: 'realtime',
    })
    expect(created.state).toBe('saved')
    const channelId = (created as { id: string }).id

    const listeners = new Map<string, Array<(ev?: unknown) => void>>()
    const sentFrames: string[] = []
    let socketClosed = false
    const fakeSocket: FeishuWsClientLike = {
      addEventListener: (type, fn) => {
        const list = listeners.get(type) ?? []
        list.push(fn as (ev?: unknown) => void)
        listeners.set(type, list)
      },
      send: (d) => { sentFrames.push(d) },
      close: () => { socketClosed = true },
    }
    const arrived: string[] = []
    const mgr = createFeishuWsManager({
      channels: () => readInboxChannels(root),
      resolveCredential: async () => ({ state: 'resolved', value: JSON.stringify({ appId: 'cli_ws', appSecret: 'sec_ws' }), source: 'file' }),
      recordPoll: (id, ok, error) => { mutateInboxChannels(root, { kind: 'channel-poll-record', channelId: id, ok, ...(error ? { error } : {}) }) },
      recordMessage: (ch, msg) => {
        const res = mutateInboxMessages(root, {
          kind: 'message-record',
          channelId: ch.channelId,
          channelType: ch.type,
          externalId: msg.externalId,
          senderName: msg.senderName,
          text: msg.text,
          ...(msg.receivedAt ? { receivedAt: msg.receivedAt } : {}),
        }, {
          knownChannel: (id) => {
            const read = readInboxChannels(root)
            return read.state === 'read' ? read.channels.find((c) => c.channelId === id)?.type ?? null : null
          },
          knownMatter: () => true,
        })
        return res.state === 'saved' && !res.deduplicated
      },
      deliverArrival: (_ch, items) => { arrived.push(...items.map((i) => i.text)) },
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({ code: 0, data: { URL: 'wss://ws.feishu.cn/connect?ticket=abc', ClientConfig: { PingInterval: 30 } } }),
      }),
      createWebSocket: () => fakeSocket,
    })

    mgr.start()
    await new Promise((r) => setTimeout(r, 20))
    expect(mgr.activeChannelIds()).toEqual([channelId])
    for (const fn of listeners.get('open') ?? []) fn()

    const payload = JSON.stringify({
      header: { event_id: 'evt-1', event_type: 'im.message.receive_v1' },
      event: {
        sender: { sender_id: { open_id: 'ou_alice' } },
        message: { message_id: 'om_ws_001', message_type: 'text', create_time: String(Date.parse('2026-12-07T08:00:00.000Z')), content: JSON.stringify({ text: '德国站缺货预警' }) },
      },
    })
    // Also verify binary/protobuf-prefixed frame decoding directly.
    const binDecoded = parseFeishuWsEventFrame(Buffer.from(`\u0008\u0001\u0012\u0010${payload}`, 'utf8'))
    expect(binDecoded?.message.text).toBe('德国站缺货预警')

    for (const fn of listeners.get('message') ?? []) fn({ data: payload })
    for (const fn of listeners.get('message') ?? []) fn({ data: payload })

    const stored = readInboxMessages(root)
    expect(stored.state).toBe('read')
    if (stored.state === 'read') {
      expect(stored.messages).toHaveLength(1)
      expect(stored.messages[0]?.text).toBe('德国站缺货预警')
    }
    expect(arrived).toEqual(['德国站缺货预警'])
    expect(sentFrames.some((s) => s.includes('evt-1'))).toBe(true)

    mgr.stop()
    expect(socketClosed).toBe(true)
  })

  it('requires confirmed:true on POST /.sage/inbox/messages message-reply and persists settings.notifications.inboxWakeTier', async () => {
    const root = tempRoot('sage-bc13-reply-')
    const chRes = mutateInboxChannels(root, {
      kind: 'channel-create',
      type: 'feishu',
      source: 'platform',
      name: '飞书审批群',
      credentialsRef: 'FEISHU_APP_CREDENTIAL',
      wakePolicy: { mode: 'websocket', intervalSec: 300 },
    })
    const channelId = (chRes as { id: string }).id
    const msgRes = mutateInboxMessages(root, {
      kind: 'message-record',
      channelId,
      channelType: 'feishu',
      externalId: 'om_ext_123',
      senderName: '张三',
      text: '请确认采购价',
    }, { knownChannel: () => 'feishu', knownMatter: () => true })
    const messageId = (msgRes as { id: string }).id

    const httpCalls: Array<{ url: string; body: string }> = []
    const wiring = createInboxWiring({
      root,
      credentialPresence: async () => 'configured',
      resolveCredential: async () => ({ state: 'resolved', value: JSON.stringify({ appId: 'cli_1', appSecret: 'sec_1' }), source: 'file' }),
      deliver: () => undefined,
      messageDeps: { knownChannel: () => 'feishu', knownMatter: () => true },
      fetchImpl: async (url, init) => {
        httpCalls.push({ url, body: init.body ?? '' })
        if (url.includes('tenant_access_token')) {
          return { ok: true, json: async () => ({ code: 0, tenant_access_token: 't-token-99', expire: 7200 }) }
        }
        return { ok: true, json: async () => ({ code: 0, data: { message_id: 'om_reply_77' } }) }
      },
    })
    cleanups.push(() => wiring.stop())

    const settings = createSettings({
      file: join(root, DATA_FILES.preferencesSettings),
      now: () => '2026-12-07T09:00:00.000Z',
      randomKey: () => randomBytes(32),
    })

    const providers = createSageAppServiceProviders({
      viewState: { status: 'ready', message: 'ok', retryable: false },
      vault: { status: () => 'signed-out', snapshot: () => ({ status: 'signed-out', displayName: null }), identitySession: () => null, signOut: () => undefined } as never,
      adapter: { startLogin: async () => ({ ok: false as const, code: 'probe' }) } as never,
      callerBinding: { correlation: 'bc13:reply' },
      framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 1 }) as never,
      inboxMessagesStoreRead: () => { const s = readInboxMessages(root); return s.state === 'read' ? s : undefined },
      inboxMessagesStoreWrite: (req) => req.kind === 'message-reply' ? wiring.replyMessage(req) : undefined,
      settings: () => { const s = settings.snapshot(); return s.readState === 'unreadable' ? undefined : { savedAt: s.savedAt, families: s.families } },
      settingsSave: (req) => { const s = settings.save(req); return s === undefined ? undefined : { family: req.family, savedAt: s.savedAt } },
    })

    // Unconfirmed reply rejected with 400
    const bad = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/inbox/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'message-reply', messageId, text: '已确认', confirmed: false }),
      }),
      { callerBinding: { correlation: 'bc13:reply' }, providers },
    )
    expect(bad.status).toBe(400)
    expect(httpCalls).toHaveLength(0)

    // Confirmed reply calls Feishu API and persists repliedAt
    const good = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/inbox/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'message-reply', messageId, text: '同意按新报价下单', confirmed: true }),
      }),
      { callerBinding: { correlation: 'bc13:reply' }, providers },
    )
    expect(good.status).toBe(200)
    expect(await good.json()).toMatchObject({ state: 'saved', entity: 'message', id: messageId })
    expect(httpCalls.some((c) => c.url.includes('/im/v1/messages/om_ext_123/reply'))).toBe(true)
    const after = readInboxMessages(root)
    expect(after.state === 'read' && after.messages[0]?.lastReplyText).toBe('同意按新报价下单')

    // Wake tier persistence through /.sage/settings
    const saveSettings = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/settings', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ family: 'notifications', patch: { inboxWakeTier: 'proactive' } }),
      }),
      { callerBinding: { correlation: 'bc13:reply' }, providers },
    )
    expect(saveSettings.status).toBe(200)
    const readSettings = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/settings', { method: 'GET' }),
      { callerBinding: { correlation: 'bc13:reply' }, providers },
    )
    const settingsJson = await readSettings.json() as { families?: { notifications?: { inboxWakeTier?: string } } }
    expect(settingsJson.families?.notifications?.inboxWakeTier).toBe('proactive')
  })
})

describe('BC-14: MCP OAuth 2.1 + PKCE S256 + RFC 8707 + Host Credentials', () => {
  it('completes RFC 9728 discovery, PKCE S256 loopback authorization, refresh rotation, and route round-trip', async () => {
    const root = tempRoot('sage-bc14-')
    const pkce = generatePkcePair()
    expect(pkce.method).toBe('S256')
    const expectedChallenge = createHash('sha256').update(pkce.codeVerifier, 'ascii').digest('base64url')
    expect(pkce.codeChallenge).toBe(expectedChallenge)

    const tokenRequests: URLSearchParams[] = []
    const authServer = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (url.pathname === '/.well-known/oauth-protected-resource/mcp' || url.pathname === '/.well-known/oauth-protected-resource') {
        const origin = `http://127.0.0.1:${String((authServer.address() as { port: number }).port)}`
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ resource: `${origin}/mcp`, authorization_servers: [origin] }))
        return
      }
      if (url.pathname === '/.well-known/oauth-authorization-server') {
        const origin = `http://127.0.0.1:${String((authServer.address() as { port: number }).port)}`
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({
          authorization_endpoint: `${origin}/authorize`,
          token_endpoint: `${origin}/token`,
          registration_endpoint: `${origin}/register`,
          code_challenge_methods_supported: ['S256'],
        }))
        return
      }
      if (url.pathname === '/register' && req.method === 'POST') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ client_id: 'dyn-client-123' }))
        return
      }
      if (url.pathname === '/token' && req.method === 'POST') {
        const chunks: Buffer[] = []
        req.on('data', (c: Buffer) => chunks.push(c))
        req.on('end', () => {
          const body = new URLSearchParams(Buffer.concat(chunks).toString('utf8'))
          tokenRequests.push(body)
          const grant = body.get('grant_type')
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify({
            access_token: grant === 'refresh_token' ? 'at_rotated_2' : 'at_initial_1',
            refresh_token: grant === 'refresh_token' ? 'rt_rotated_2' : 'rt_initial_1',
            expires_in: 3600,
          }))
        })
        return
      }
      res.writeHead(404).end()
    })
    await new Promise<void>((resolve) => authServer.listen(0, '127.0.0.1', () => resolve()))
    cleanups.push(() => new Promise<void>((resolve) => authServer.close(() => resolve())))
    const port = (authServer.address() as { port: number }).port
    const mcpUrl = `http://127.0.0.1:${String(port)}/mcp`

    const credWrites = new Map<string, string>()
    let seenAuthUrl = ''
    const coordinator = createMcpOAuthCoordinator({
      sageRoot: root,
      setCredential: async (name, value) => { credWrites.set(name, value); return true },
      openExternal: async (authUrl) => {
        seenAuthUrl = authUrl
        const parsed = new URL(authUrl)
        const cb = new URL(parsed.searchParams.get('redirect_uri')!)
        cb.searchParams.set('code', 'auth-code-999')
        cb.searchParams.set('state', parsed.searchParams.get('state')!)
        void fetch(cb.toString())
      },
    })

    const providers = createSageAppServiceProviders({
      viewState: { status: 'ready', message: 'ok', retryable: false },
      vault: { status: () => 'signed-out', snapshot: () => ({ status: 'signed-out', displayName: null }), identitySession: () => null, signOut: () => undefined } as never,
      adapter: { startLogin: async () => ({ ok: false as const, code: 'probe' }) } as never,
      callerBinding: { correlation: 'bc14:oauth' },
      framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 1 }) as never,
      mcpOAuth: (req) => req.action === 'oauth-start' ? coordinator.authorize(req) : coordinator.refresh(req),
    })

    const startRes = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/extensions/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'oauth-start', serverName: 'github-mcp', url: mcpUrl }),
      }),
      { callerBinding: { correlation: 'bc14:oauth' }, providers },
    )
    expect(startRes.status).toBe(200)
    const startJson = await startRes.json() as Record<string, unknown>
    expect(startJson).toMatchObject({
      state: 'oauth-authorized',
      serverName: 'github-mcp',
      credentialRef: 'MCP_OAUTH_GITHUB_MCP_ACCESS',
      resource: mcpUrl,
    })

    const authParsed = new URL(seenAuthUrl)
    expect(authParsed.searchParams.get('code_challenge_method')).toBe('S256')
    expect(authParsed.searchParams.get('resource')).toBe(mcpUrl)
    expect(credWrites.get('MCP_OAUTH_GITHUB_MCP_ACCESS')).toBe('Bearer at_initial_1')
    expect(credWrites.get('MCP_OAUTH_GITHUB_MCP_REFRESH')).toBe('rt_initial_1')
    expect(tokenRequests[0]?.get('resource')).toBe(mcpUrl)

    // Refresh token rotation
    const refreshRes = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/extensions/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'oauth-refresh', serverName: 'github-mcp', url: mcpUrl }),
      }),
      { callerBinding: { correlation: 'bc14:oauth' }, providers },
    )
    expect(await refreshRes.json()).toMatchObject({ state: 'oauth-authorized', credentialRef: 'MCP_OAUTH_GITHUB_MCP_ACCESS' })
    expect(credWrites.get('MCP_OAUTH_GITHUB_MCP_ACCESS')).toBe('Bearer at_rotated_2')
    expect(credWrites.get('MCP_OAUTH_GITHUB_MCP_REFRESH')).toBe('rt_rotated_2')
  })
})

describe('BC-15: Cron/Daily/Weekly Scheduling, MisfirePolicy & Opt-in LaunchAgent', () => {
  it('computes accurate daily/weekly/cron ticks and persists misfirePolicy through automation store & route', async () => {
    expect(computeNextRunAt({ kind: 'daily', time: '09:30', timeZone: 'UTC' }, '2026-12-07T08:00:00.000Z'))
      .toBe('2026-12-07T09:30:00.000Z')
    expect(computeNextRunAt({ kind: 'daily', time: '09:30', timeZone: 'UTC' }, '2026-12-07T09:30:00.000Z'))
      .toBe('2026-12-08T09:30:00.000Z')
    // 2026-12-07 is Monday (day 1). Weekly Mon+Wed at 10:00 -> next after Mon 11:00 is Wed Dec 09 10:00.
    expect(computeNextRunAt({ kind: 'weekly', weekdays: [1, 3], time: '10:00', timeZone: 'UTC' }, '2026-12-07T11:00:00.000Z'))
      .toBe('2026-12-09T10:00:00.000Z')
    expect(computeNextRunAt({ kind: 'cron', expression: '*/15 9-10 * * 1-5', timeZone: 'UTC' }, '2026-12-07T09:10:00.000Z'))
      .toBe('2026-12-07T09:15:00.000Z')

    const root = tempRoot('sage-bc15-store-')
    const store = createAutomationStore({
      definitionsFile: join(root, DATA_FILES.automationDefinitions),
      runsFile: join(root, DATA_FILES.automationRuns),
      now: () => '2026-12-07T08:00:00.000Z',
      nextId: () => 'cron1',
      randomKey: () => randomBytes(32),
    })
    const providers = createSageAppServiceProviders({
      viewState: { status: 'ready', message: 'ok', retryable: false },
      vault: { status: () => 'signed-out', snapshot: () => ({ status: 'signed-out', displayName: null }), identitySession: () => null, signOut: () => undefined } as never,
      adapter: { startLogin: async () => ({ ok: false as const, code: 'probe' }) } as never,
      callerBinding: { correlation: 'bc15:store' },
      framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 1 }) as never,
      automation: () => store.snapshot('running'),
      automationWrite: (req) => store.writeRequest(req),
    })

    const saveRes = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/automation', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          operation: 'save',
          definition: {
            name: '工作日早报',
            schedule: { kind: 'cron', expression: '0 9 * * 1-5', timeZone: 'UTC' },
            playbookRef: 'pb-morning',
            enabled: true,
            misfirePolicy: 'run-once',
          },
        }),
      }),
      { callerBinding: { correlation: 'bc15:store' }, providers },
    )
    expect(saveRes.status).toBe(200)
    expect(await saveRes.json()).toMatchObject({
      state: 'saved',
      definition: {
        misfirePolicy: 'run-once',
        nextRunAt: '2026-12-07T09:00:00.000Z',
      },
    })
  })

  it('honors misfirePolicy skip vs run-once across ticks and scheduler resume, and gates LaunchAgent on user consent', async () => {
    let seq = 0
    const nextId = () => String(++seq)
    const skipPlan = planAutomationTick(
      '2026-12-07T12:00:00.000Z',
      [{
        definitionId: 'def-skip',
        name: 'Skip missed',
        schedule: { kind: 'daily', time: '09:00', timeZone: 'UTC' },
        playbookRef: 'pb-1',
        enabled: true,
        nextRunAt: '2026-12-07T09:00:00.000Z',
        misfirePolicy: 'skip',
      }],
      nextId,
      { execute: true, misfireGraceMs: 60_000 },
    )
    expect(skipPlan.due).toHaveLength(0)
    expect(skipPlan.runs[0]).toMatchObject({ outcome: 'skipped', reason: 'missed-window' })
    expect(skipPlan.definitions[0]?.nextRunAt).toBe('2026-12-08T09:00:00.000Z')

    // Resume preserves overdue run-once definition so next tick executes catch-up once.
    let ledger = {
      definitions: [{
        definitionId: 'def-catchup',
        name: 'Catch up once',
        schedule: { kind: 'daily' as const, time: '09:00', timeZone: 'UTC' },
        playbookRef: 'pb-1',
        enabled: true,
        nextRunAt: '2026-12-07T09:00:00.000Z',
        misfirePolicy: 'run-once' as const,
      }],
      runs: [] as const,
    }
    const execCalls: string[] = []
    const scheduler = createAutomationScheduler({
      ledger: {
        read: () => ledger,
        commit: (next) => { ledger = next as typeof ledger; return true },
      },
      now: () => '2026-12-07T11:00:00.000Z',
      runId: nextId,
      execute: async (ref) => { execCalls.push(ref); return { ok: true, runRef: 'pb-run-1' } },
    })
    cleanups.push(() => scheduler.stop())
    scheduler.start()
    scheduler.pause()
    scheduler.resume()
    expect(ledger.definitions[0]?.nextRunAt).toBe('2026-12-07T09:00:00.000Z')
    scheduler.tick()
    await new Promise((r) => setTimeout(r, 10))
    expect(execCalls).toEqual(['pb-1'])
    expect(ledger.definitions[0]?.nextRunAt).toBe('2026-12-08T09:00:00.000Z')
    // Second tick at same time does NOT double-fire.
    scheduler.tick()
    expect(execCalls).toEqual(['pb-1'])

    // Opt-in LaunchAgent generation, symlink protection, and cleanup.
    const home = tempRoot('sage-launchagent-')
    const xml = buildLaunchAgentPlistXml({
      definitionId: 'auto_daily',
      executablePath: '/Applications/Sage.app/Contents/MacOS/Sage',
      schedule: { kind: 'daily', time: '09:30' },
    })
    expect(xml).toContain('<string>com.sage.automation.auto_daily</string>')
    expect(xml).toContain('<key>Hour</key>')

    const denied = await installLaunchAgent({
      homeDir: home,
      definitionId: 'auto_daily',
      executablePath: '/Applications/Sage.app/Contents/MacOS/Sage',
      schedule: { kind: 'daily', time: '09:30' },
      userAuthorized: false,
    })
    expect(denied).toEqual({ ok: false, code: 'launch-agent-consent-required' })

    const launchctlArgs: readonly string[][] = []
    const installed = await installLaunchAgent({
      homeDir: home,
      definitionId: 'auto_daily',
      executablePath: '/Applications/Sage.app/Contents/MacOS/Sage',
      schedule: { kind: 'daily', time: '09:30' },
      userAuthorized: true,
      runLaunchctl: async (args) => { launchctlArgs.push(args); return true },
    })
    expect(installed.ok).toBe(true)
    const plistFile = launchAgentPlistPath(home, 'auto_daily')!
    expect(existsSync(plistFile)).toBe(true)
    expect(readFileSync(plistFile, 'utf8')).toContain('com.sage.automation.auto_daily')
    expect(launchctlArgs[0]?.[0]).toBe('load')

    expect(await uninstallLaunchAgent({ homeDir: home, definitionId: 'auto_daily', userAuthorized: true })).toEqual({ ok: true })
    expect(existsSync(plistFile)).toBe(false)

    // Symlink at target path must be refused.
    const dec = join(home, 'decoy.txt')
    writeFileSync(dec, 'x')
    symlinkSync(dec, plistFile)
    const symRefused = await installLaunchAgent({
      homeDir: home,
      definitionId: 'auto_daily',
      executablePath: '/Applications/Sage.app/Contents/MacOS/Sage',
      schedule: { kind: 'daily', time: '09:30' },
      userAuthorized: true,
    })
    expect(symRefused).toEqual({ ok: false, code: 'launch-agent-symlink-refused' })
  })
})
