import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import type { InboxChannelRecord } from '../src/main/inbox/inbox-channel-store.js'
import { createInboxFileDropProvider, inboxDropDir } from '../src/main/inbox/inbox-provider-file.js'

const roots: string[] = []
const root = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'sage-inbox-drop-'))
  roots.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const channel = (channelId = 'INB-00000001'): InboxChannelRecord => ({
  channelId,
  type: 'feishu',
  source: 'file',
  name: '测试渠道',
  chatId: null,
  credentialsRef: 'FEISHU_BOT',
  wakePolicy: { mode: 'poll', intervalSec: 60 },
  status: 'active',
  lastPollAt: null,
  lastError: null,
  createdAt: '2026-11-12T00:00:00.000Z',
  updatedAt: '2026-11-12T00:00:00.000Z',
})

const drop = (dir: string, channelId: string, name: string, body: unknown): void => {
  const target = inboxDropDir(dir, channelId)
  mkdirSync(target, { recursive: true })
  writeFileSync(join(target, name), typeof body === 'string' ? body : JSON.stringify(body), 'utf8')
}

describe('inbox file-drop provider', () => {
  it('refuses a channel id that is not one safe path segment (BR-68)', async () => {
    const dir = root()
    const provider = createInboxFileDropProvider({ root: dir })
    for (const channelId of ['../escape', 'a/b', '.hidden', '']) {
      await expect(provider({ channel: channel({ channelId }), credentialsRef: 'X' }))
        .resolves.toEqual({ state: 'unavailable', code: 'inbox-drop-path-invalid' })
    }
  })

  it('answers an honest empty fetch when the drop directory is absent', async () => {
    const dir = root()
    const provider = createInboxFileDropProvider({ root: dir })
    await expect(provider({ channel: channel(), credentialsRef: 'X' })).resolves.toEqual({ state: 'fetched', messages: [] })
  })

  it('fetches every valid drop file sorted by name', async () => {
    const dir = root()
    drop(dir, 'INB-00000001', 'b.json', { externalId: 'msg-2', senderName: '乙', text: '第二条' })
    drop(dir, 'INB-00000001', 'a.json', { externalId: 'msg-1', senderName: '甲', text: '第一条', receivedAt: '2026-11-12T01:00:00.000Z' })
    const provider = createInboxFileDropProvider({ root: dir })
    const fetched = await provider({ channel: channel(), credentialsRef: 'X' })
    expect(fetched.state).toBe('fetched')
    if (fetched.state !== 'fetched') return
    expect(fetched.messages.map((m) => m.externalId)).toEqual(['msg-1', 'msg-2'])
    expect(fetched.messages[0]?.receivedAt).toBe('2026-11-12T01:00:00.000Z')
  })

  it('fails the fetch with the named code on a malformed drop file', async () => {
    const dir = root()
    drop(dir, 'INB-00000001', 'bad.json', '{not json')
    drop(dir, 'INB-00000001', 'ok.json', { externalId: 'msg-1', senderName: '甲', text: 'ok' })
    const provider = createInboxFileDropProvider({ root: dir })
    await expect(provider({ channel: channel(), credentialsRef: 'X' }))
      .resolves.toEqual({ state: 'unavailable', code: 'inbox-drop-file-invalid' })
  })

  it('rejects drops that violate the message-record field bounds', async () => {
    const dir = root()
    drop(dir, 'INB-00000001', 'bad-id.json', { externalId: 'bad id!', senderName: '甲', text: 'x' })
    drop(dir, 'INB-00000002', 'empty-name.json', { externalId: 'msg-1', senderName: '  ', text: 'x' })
    const provider = createInboxFileDropProvider({ root: dir })
    await expect(provider({ channel: channel('INB-00000001'), credentialsRef: 'X' }))
      .resolves.toEqual({ state: 'unavailable', code: 'inbox-drop-file-invalid' })
    await expect(provider({ channel: channel('INB-00000002'), credentialsRef: 'X' }))
      .resolves.toEqual({ state: 'unavailable', code: 'inbox-drop-file-invalid' })
  })

  it('scopes drops per channel — one channel never sees another directory', async () => {
    const dir = root()
    drop(dir, 'INB-00000002', 'a.json', { externalId: 'msg-9', senderName: '乙', text: '别的渠道' })
    const provider = createInboxFileDropProvider({ root: dir })
    const fetched = await provider({ channel: channel('INB-00000001'), credentialsRef: 'X' })
    expect(fetched).toEqual({ state: 'fetched', messages: [] })
  })

  it('sanitizes business drop file summaries before bounding', async () => {
    const dir = root()
    const target = inboxDropDir(dir, 'INB-00000001')
    mkdirSync(target, { recursive: true })
    const sensitive = 'AGT-005 D04-05 A3'
    const fileName = `${'x'.repeat(118)} ${sensitive}.csv`
    const contents = 'a,b\n1,2\n'
    writeFileSync(join(target, fileName), contents, 'utf8')
    const provider = createInboxFileDropProvider({ root: dir })
    const fetched = await provider({ channel: channel(), credentialsRef: 'X' })
    expect(fetched.state).toBe('fetched')
    if (fetched.state !== 'fetched') return
    expect(fetched.messages).toHaveLength(1)
    const text = fetched.messages[0]!.text
    for (const secret of ['AGT-005', 'D04-05', 'A3']) expect(text).not.toContain(secret)
    expect(text).toContain('[REDACTED]')
    expect(text).toContain('CSV')
    expect(text).toContain('8 B')
    expect(text.length).toBeLessThanOrEqual(2000)
    expect(fetched.messages[0]!.externalId).toContain('file-drop:')
    const saved = readFileSync(join(target, fileName), 'utf8')
    expect(saved).toBe(contents)
  })
})
