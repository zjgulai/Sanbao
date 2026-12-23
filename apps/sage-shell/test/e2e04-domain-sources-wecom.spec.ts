import { createHash, createHmac, randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import {
  createDomainWatchSource,
  removeDomainWatchRule,
  toggleDomainWatchRule,
  upsertDomainWatchRule,
} from '../src/main/domain/watch-source.js'
import {
  createDomainScheduleSource,
  saveDomainScheduleBinding,
  toggleDomainScheduleBinding,
} from '../src/main/domain/schedule-source.js'
import {
  createDomainWebhookSource,
  removeDomainWebhookSource,
  toggleDomainWebhookSource,
  upsertDomainWebhookSource,
} from '../src/main/domain/webhook-source.js'
import {
  createWecomWebhookReceiver,
  parseWecomCallbackPayload,
  verifyWecomHmacSignature,
  verifyWecomSignature,
} from '../src/main/inbox/inbox-provider-wecom-webhook.js'

const tempDirs: string[] = []
const activeStops: Array<() => Promise<void> | void> = []

function makeTempDir(prefix: string): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  while (activeStops.length > 0) {
    const fn = activeStops.pop()
    if (fn !== undefined) {
      await Promise.resolve(fn()).catch(() => undefined)
    }
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir !== undefined) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe('domain sources CRUD & hot-reload (E2E-04)', () => {
  it('supports fs-watch upsert, toggle, remove, corrupt-file guard, and reload()', () => {
    const dir = makeTempDir('sage-e2e04-watch-')
    const watchTarget = join(dir, 'drop-target')
    mkdirSync(watchTarget, { recursive: true })
    const rulesFile = join(dir, 'watch-sources.json')
    const stateFile = join(dir, 'watch-state.v1')

    // Rejects relative directory (adoptablePath guard)
    expect(upsertDomainWatchRule(rulesFile, {
      watchId: 'w-bad',
      name: '坏路径',
      directory: 'relative/path',
      instruction: '检查文件',
      workspaceRoot: null,
      expertRef: null,
      matterRef: null,
    })).toBe(false)

    expect(upsertDomainWatchRule(rulesFile, {
      watchId: 'w-1',
      name: '账单目录',
      directory: watchTarget,
      instruction: '汇总新落盘账单',
      workspaceRoot: watchTarget,
      expertRef: 'AGT-040',
      matterRef: null,
    })).toBe(true)
    expect(statSync(rulesFile).mode & 0o777).toBe(0o600)

    const source = createDomainWatchSource({
      rulesFile,
      stateFile,
      ingest: () => {},
      now: () => '2026-12-01T11:30:00.000Z',
      randomKey: () => randomBytes(32),
    })
    activeStops.push(() => source.stop())

    source.start()
    expect(source.status()).toEqual([
      { watchId: 'w-1', directory: watchTarget, armed: true, reason: null },
    ])

    expect(toggleDomainWatchRule(rulesFile, 'w-1', false)).toBe(true)
    source.reload()
    expect(source.status()).toEqual([
      { watchId: 'w-1', directory: watchTarget, armed: false, reason: 'watch-disabled' },
    ])

    expect(toggleDomainWatchRule(rulesFile, 'w-1', true)).toBe(true)
    source.reload()
    expect(source.status()).toEqual([
      { watchId: 'w-1', directory: watchTarget, armed: true, reason: null },
    ])

    expect(removeDomainWatchRule(rulesFile, 'w-1')).toBe(true)
    source.reload()
    expect(source.status()).toEqual([])

    // Refuses overwriting corrupt JSON
    writeFileSync(rulesFile, '{broken-watch')
    expect(toggleDomainWatchRule(rulesFile, 'w-1', false)).toBe(false)
    expect(removeDomainWatchRule(rulesFile, 'w-1')).toBe(false)
  })

  it('supports schedule binding toggle and skips disabled bindings during poll/reload', async () => {
    const dir = makeTempDir('sage-e2e04-sched-')
    const bindingsFile = join(dir, 'schedule-bindings.json')
    const stateFile = join(dir, 'schedule-state.v1')

    expect(saveDomainScheduleBinding(bindingsFile, {
      scheduleId: 'sched-1',
      workspaceRoot: dir,
      expertRef: 'AGT-032',
      matterRef: null,
    })).toBe(true)
    expect(saveDomainScheduleBinding(bindingsFile, {
      scheduleId: 'sched-2',
      workspaceRoot: dir,
      expertRef: 'AGT-002',
      matterRef: null,
    })).toBe(true)

    expect(toggleDomainScheduleBinding(bindingsFile, 'sched-1', false)).toBe(true)

    let deliveryTime = '2026-12-01T11:30:00.000Z'
    const ingested: string[] = []
    const schedSource = createDomainScheduleSource({
      bindingsFile,
      stateFile,
      callBridge: async () => ({
        ok: true,
        result: {
          entries: [
            { id: 'sched-1', title: '已禁用任务', prompt: '忽略', lastDeliveryAt: deliveryTime },
            { id: 'sched-2', title: '启用任务', prompt: '执行', lastDeliveryAt: deliveryTime },
          ],
        },
      }),
      ingest: (trigger) => { ingested.push(trigger.sourceId) },
      now: () => '2026-12-01T11:35:00.000Z',
      randomKey: () => randomBytes(32),
    })

    // First poll sets baseline for enabled sched-2; second poll delivers only sched-2
    await schedSource.poll()
    deliveryTime = '2026-12-01T11:35:00.000Z'
    await schedSource.reload()

    expect(ingested).toEqual(['schedule:sched-2'])
    expect(schedSource.status()).toEqual([
      { scheduleId: 'sched-1', armed: false, reason: 'schedule-disabled' },
      { scheduleId: 'sched-2', armed: true, reason: null },
    ])
  })

  it('supports webhook source CRUD, adoptablePath validation, and hot-reload()', async () => {
    const dir = makeTempDir('sage-e2e04-webhook-')
    const sourcesFile = join(dir, 'webhook-sources.json')

    expect(upsertDomainWebhookSource(sourcesFile, {
      sourceId: 'gh-bad',
      kind: 'github',
      secret: 'test-hmac-secret',
      workspaceRoot: 'not/absolute',
      expertRef: null,
      matterRef: null,
      prompt: null,
    })).toBe(false)

    expect(upsertDomainWebhookSource(sourcesFile, {
      sourceId: 'gh-main',
      kind: 'github',
      secret: 'test-hmac-secret',
      workspaceRoot: dir,
      expertRef: 'AGT-047',
      matterRef: null,
      prompt: '检查变更',
    })).toBe(true)

    const webhookSource = createDomainWebhookSource({
      sourcesFile,
      port: 0,
      ingest: () => {},
      now: () => '2026-12-01T11:36:00.000Z',
    })
    activeStops.push(() => webhookSource.stop())

    webhookSource.start()
    await new Promise((r) => setTimeout(r, 30))
    expect(webhookSource.status()).toEqual([
      { sourceId: 'gh-main', armed: true, reason: null },
    ])
    expect(webhookSource.port()).toBeGreaterThan(0)

    expect(toggleDomainWebhookSource(sourcesFile, 'gh-main', false)).toBe(true)
    webhookSource.reload()
    expect(webhookSource.status()).toEqual([
      { sourceId: 'gh-main', armed: false, reason: 'webhook-disabled' },
    ])
    expect(webhookSource.port()).toBeNull()

    expect(removeDomainWebhookSource(sourcesFile, 'gh-main')).toBe(true)
    webhookSource.reload()
    expect(webhookSource.status()).toEqual([])
  })
})

describe('wecom webhook inbox adapter (E2E-04)', () => {
  function signWecomSha1(tokenValue: string, timestamp: string, nonce: string, encrypt = ''): string {
    const items = encrypt === '' ? [tokenValue, timestamp, nonce] : [tokenValue, timestamp, nonce, encrypt]
    return createHash('sha1').update(items.sort().join('')).digest('hex')
  }

  it('verifies WeCom SHA-1/HMAC signatures and parses XML & JSON payloads safely', () => {
    const nowMs = 1764560000000
    const sig = signWecomSha1('verify-key-123', '1764560000', 'nonce-7')
    expect(verifyWecomSignature({ token: 'verify-key-123', timestamp: '1764560000', nonce: 'nonce-7', signature: sig, nowMs })).toBe(true)
    expect(verifyWecomSignature({ token: 'verify-key-123', timestamp: '1764560000', nonce: 'nonce-8', signature: sig, nowMs })).toBe(false)
    expect(verifyWecomSignature({ token: 'verify-key-123', timestamp: '1764560000', nonce: 'nonce-7', signature: sig, nowMs: nowMs + 3_600_001 })).toBe(false)

    const body = Buffer.from('{"externalId":"wecom-1","senderName":"Alice","text":"hi"}', 'utf8')
    const hmac = `sha256=${createHmac('sha256', 'hmac-sec').update(body).digest('hex')}`
    expect(verifyWecomHmacSignature(hmac, 'hmac-sec', body)).toBe(true)
    expect(verifyWecomHmacSignature('sha256=deadbeef', 'hmac-sec', body)).toBe(false)

    const xml = [
      '<xml>',
      '<ToUserName><![CDATA[corp-1]]></ToUserName>',
      '<FromUserName><![CDATA[ZhangSan]]></FromUserName>',
      '<CreateTime>1764560000</CreateTime>',
      '<MsgType><![CDATA[text]]></MsgType>',
      '<Content><![CDATA[客户咨询新品售后]]></Content>',
      '<MsgId>900123456</MsgId>',
      '</xml>',
    ].join('')
    const fromXml = parseWecomCallbackPayload(xml)
    expect(fromXml).toEqual({
      externalId: '900123456',
      senderName: 'ZhangSan',
      text: '客户咨询新品售后',
      receivedAt: new Date(1764560000 * 1000).toISOString(),
    })

    // Rejects XXE / DOCTYPE payloads
    expect(parseWecomCallbackPayload('<!DOCTYPE foo><xml><MsgId>1</MsgId></xml>')).toBeNull()
  })

  it('serves loopback GET challenge and POST signed delivery with externalId deduplication', async () => {
    const received: Array<{ readonly channelId: string; readonly externalId: string; readonly text: string }> = []
    const receiver = createWecomWebhookReceiver({
      port: 0,
      now: () => 1764560100_000,
      resolveChannel: (channelId) => (
        channelId === 'wecom-support'
          ? { channelId, verifyKey: 'wecom-test-secret', hmacSecret: 'hmac-sec' }
          : null
      ),
      onMessage: (channelId, msg) => {
        received.push({ channelId, externalId: msg.externalId, text: msg.text })
      },
    })
    activeStops.push(() => receiver.stop())

    const port = await receiver.start()
    expect(port).toBeGreaterThan(0)

    const ts = '1764560100'
    const nonce = 'n-1'
    const validSig = signWecomSha1('wecom-test-secret', ts, nonce, 'ECHO_OK')

    const challengeBad = await fetch(`http://127.0.0.1:${String(port)}/wecom/wecom-support?msg_signature=bad&timestamp=${ts}&nonce=${nonce}&echostr=ECHO_OK`)
    expect(challengeBad.status).toBe(401)

    const challengeOk = await fetch(`http://127.0.0.1:${String(port)}/wecom/wecom-support?msg_signature=${validSig}&timestamp=${ts}&nonce=${nonce}&echostr=ECHO_OK`)
    expect(challengeOk.status).toBe(200)
    expect(await challengeOk.text()).toBe('ECHO_OK')

    const postXml = '<xml><MsgId>wm-88</MsgId><FromUserName><![CDATA[LiSi]]></FromUserName><Content><![CDATA[订单加急]]></Content><CreateTime>1764560105</CreateTime></xml>'
    const postSig = signWecomSha1('wecom-test-secret', ts, nonce)

    const unauthorized = await fetch(`http://127.0.0.1:${String(port)}/wecom/wecom-support?signature=wrong&timestamp=${ts}&nonce=${nonce}`, {
      method: 'POST',
      headers: { 'content-type': 'application/xml' },
      body: postXml,
    })
    expect(unauthorized.status).toBe(401)

    const first = await fetch(`http://127.0.0.1:${String(port)}/wecom/wecom-support?signature=${postSig}&timestamp=${ts}&nonce=${nonce}`, {
      method: 'POST',
      headers: { 'content-type': 'application/xml' },
      body: postXml,
    })
    expect(first.status).toBe(200)

    const replay = await fetch(`http://127.0.0.1:${String(port)}/wecom/wecom-support?signature=${postSig}&timestamp=${ts}&nonce=${nonce}`, {
      method: 'POST',
      headers: { 'content-type': 'application/xml' },
      body: postXml,
    })
    expect(replay.status).toBe(200)
    // Expired timestamp fails closed with 401 even with a valid SHA-1 signature.
    const expiredTs = '1764556499'
    const expiredSig = signWecomSha1('wecom-test-secret', expiredTs, 'n-expired')
    const expiredRes = await fetch(`http://127.0.0.1:${String(port)}/wecom/wecom-support?signature=${expiredSig}&timestamp=${expiredTs}&nonce=n-expired`, {
      method: 'POST',
      headers: { 'content-type': 'application/xml' },
      body: postXml,
    })
    expect(expiredRes.status).toBe(401)
    const expiredEchoSig = signWecomSha1('wecom-test-secret', expiredTs, 'n-expired-echo', 'ECHO_OK')
    const expiredChallenge = await fetch(`http://127.0.0.1:${String(port)}/wecom/wecom-support?msg_signature=${expiredEchoSig}&timestamp=${expiredTs}&nonce=n-expired-echo&echostr=ECHO_OK`)
    expect(expiredChallenge.status).toBe(401)

    // Body HMAC verification (`x-wecom-signature-256`) is independent of the timestamp window.
    const hmacXml = '<xml><MsgId>wm-89</MsgId><FromUserName><![CDATA[WangWu]]></FromUserName><Content><![CDATA[HMAC 放行]]></Content><CreateTime>1764560106</CreateTime></xml>'
    const hmacHeader = `sha256=${createHmac('sha256', 'hmac-sec').update(hmacXml).digest('hex')}`
    const hmacRes = await fetch(`http://127.0.0.1:${String(port)}/wecom/wecom-support?signature=deadbeef&timestamp=${expiredTs}&nonce=n-hmac`, {
      method: 'POST',
      headers: { 'content-type': 'application/xml', 'x-wecom-signature-256': hmacHeader },
      body: hmacXml,
    })
    expect(hmacRes.status).toBe(200)
    expect(received).toEqual([
      { channelId: 'wecom-support', externalId: 'wm-88', text: '订单加急' },
      { channelId: 'wecom-support', externalId: 'wm-89', text: 'HMAC 放行' },
    ])
  })
})
