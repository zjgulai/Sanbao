import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import type { InboxChannelWriteRequest } from '../src/appservice/contracts.js'
import {
  INBOX_CHANNELS_SCHEMA,
  inboxChannelsPath,
  mutateInboxChannels,
  readInboxChannels,
} from '../src/main/inbox/inbox-channel-store.js'

const roots: string[] = []
const root = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'sage-inbox-'))
  roots.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const create = (over: Partial<Extract<InboxChannelWriteRequest, { kind: 'channel-create' }>> = {}): InboxChannelWriteRequest => ({
  kind: 'channel-create',
  type: 'feishu',
  name: '产品群',
  credentialsRef: 'FEISHU_APP_CREDENTIAL',
  wakePolicy: { mode: 'poll', intervalSec: 300 },
  ...over,
})

const savedId = (outcome: ReturnType<typeof mutateInboxChannels>): string => {
  expect(outcome.state).toBe('saved')
  if (outcome.state !== 'saved') throw new Error('unreachable')
  return outcome.id
}

const readChannels = (dir: string) => {
  const read = readInboxChannels(dir)
  if (read.state !== 'read') throw new Error('unreachable')
  return read.channels
}

describe('inbox channel store', () => {
  it('reads an absent store as an honest empty read', () => {
    expect(readInboxChannels(root())).toEqual({ state: 'read', channels: [], capturedAt: expect.any(String) })
  })

  it('creates feishu and wecom channels with poll wake defaults', () => {
    const dir = root()
    const feishu = savedId(mutateInboxChannels(dir, create()))
    expect(feishu).toMatch(/^INB-[A-Z0-9]{8}$/u)
    const wecom = savedId(mutateInboxChannels(dir, create({ type: 'wecom', name: '客服群', credentialsRef: null })))
    expect(wecom).toMatch(/^INB-[A-Z0-9]{8}$/u)
    const channels = readChannels(dir)
    expect(channels).toHaveLength(2)
    expect(channels[0]?.wakePolicy).toEqual({ mode: 'poll', intervalSec: 300 })
    expect(channels[0]?.deliveryMode).toBe('silent')
    expect(channels[0]?.status).toBe('active')
    expect(channels[1]?.credentialsRef).toBeNull()
    // Credential values never enter the file — only the ref name does.
    const raw = readFileSync(inboxChannelsPath(dir), 'utf8')
    expect(raw).toContain('FEISHU_APP_CREDENTIAL')
    expect(raw).not.toContain('app-secret')
  })

  it('rejects a same-type same-name duplicate', () => {
    const dir = root()
    mutateInboxChannels(dir, create())
    expect(mutateInboxChannels(dir, create())).toMatchObject({ state: 'rejected', code: 'channel-duplicate' })
    expect(mutateInboxChannels(dir, create({ type: 'wecom' })).state).toBe('saved')
  })

  it('updates name, status and wake interval; remove deletes', () => {
    const dir = root()
    const id = savedId(mutateInboxChannels(dir, create()))
    expect(mutateInboxChannels(dir, {
      kind: 'channel-update', channelId: id, name: '产品群（主）', status: 'paused',
      wakePolicy: { mode: 'poll', intervalSec: 600 },
    }).state).toBe('saved')
    const [channel] = readChannels(dir)
    expect(channel?.name).toBe('产品群（主）')
    expect(channel?.status).toBe('paused')
    expect(channel?.wakePolicy).toEqual({ mode: 'poll', intervalSec: 600 })
    expect(mutateInboxChannels(dir, {
      kind: 'channel-update', channelId: id, deliveryMode: 'digest',
    }).state).toBe('saved')
    expect(readChannels(dir)[0]?.deliveryMode).toBe('digest')
    expect(mutateInboxChannels(dir, { kind: 'channel-remove', channelId: 'INB-ZZZZZZZZ' }))
      .toMatchObject({ state: 'rejected', code: 'channel-not-found' })
    expect(mutateInboxChannels(dir, { kind: 'channel-remove', channelId: id }).state).toBe('saved')
    expect(readChannels(dir)).toHaveLength(0)
  })

  it('records poll outcomes: success stamps lastPollAt, failure sets error state', () => {
    const dir = root()
    const id = savedId(mutateInboxChannels(dir, create()))
    expect(mutateInboxChannels(dir, { kind: 'channel-poll-record', channelId: id, ok: false, error: 'credentials-missing' }).state).toBe('saved')
    let [channel] = readChannels(dir)
    expect(channel?.status).toBe('error')
    expect(channel?.lastError).toBe('credentials-missing')
    expect(channel?.lastPollAt).toBeNull()
    expect(mutateInboxChannels(dir, { kind: 'channel-poll-record', channelId: id, ok: true }).state).toBe('saved')
    ;[channel] = readChannels(dir)
    expect(channel?.status).toBe('active')
    expect(channel?.lastError).toBeNull()
    expect(channel?.lastPollAt).toEqual(expect.any(String))
  })

  it('persists an explicit deliveryMode on create and rejects an unknown enum on read', () => {
    const dir = root()
    const id = savedId(mutateInboxChannels(dir, create({ deliveryMode: 'realtime' })))
    expect(readChannels(dir)[0]?.deliveryMode).toBe('realtime')
    // A record written before the field existed parses as 'silent' — the pre-policy behavior.
    mkdirSync(join(dir, 'inbox'), { recursive: true })
    const file = JSON.parse(readFileSync(inboxChannelsPath(dir), 'utf8')) as { entries: Record<string, unknown>[] }
    delete file.entries[0]?.deliveryMode
    writeFileSync(inboxChannelsPath(dir), JSON.stringify(file), 'utf8')
    expect(readChannels(dir)[0]?.deliveryMode).toBe('silent')
    // An unknown enum value poisons the read as unavailable, same as any schema drift.
    const entry = file.entries[0]
    if (entry === undefined) throw new Error('unreachable')
    entry.deliveryMode = 'loud'
    writeFileSync(inboxChannelsPath(dir), JSON.stringify(file), 'utf8')
    expect(readInboxChannels(dir)).toEqual({ state: 'unavailable' })
    void id
  })

  it('A13: defaults the source to file on create and for records written before the field existed', () => {
    const dir = root()
    savedId(mutateInboxChannels(dir, create()))
    expect(readChannels(dir)[0]?.source).toBe('file')
    // Legacy record without the field: the file-drop source is the migrated default.
    const file = JSON.parse(readFileSync(inboxChannelsPath(dir), 'utf8')) as { entries: Record<string, unknown>[] }
    delete file.entries[0]?.source
    writeFileSync(inboxChannelsPath(dir), JSON.stringify(file), 'utf8')
    expect(readChannels(dir)[0]?.source).toBe('file')
    // An explicit unknown source is schema drift — the whole read is unavailable.
    const entry = file.entries[0]
    if (entry === undefined) throw new Error('unreachable')
    entry.source = 'carrier-pigeon'
    writeFileSync(inboxChannelsPath(dir), JSON.stringify(file), 'utf8')
    expect(readInboxChannels(dir)).toEqual({ state: 'unavailable' })
  })

  it('rejects webhook wake policy on read — the reserved mode is never persisted', () => {
    const dir = root()
    mkdirSync(join(dir, 'inbox'), { recursive: true })
    writeFileSync(inboxChannelsPath(dir), JSON.stringify({
      schemaVersion: INBOX_CHANNELS_SCHEMA,
      entries: [{
        channelId: 'INB-AAAAAAAA', type: 'feishu', name: 'x', credentialsRef: null,
        wakePolicy: { mode: 'webhook', intervalSec: 300 }, status: 'active',
        lastPollAt: null, lastError: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
      }],
    }), 'utf8')
    expect(readInboxChannels(dir)).toEqual({ state: 'unavailable' })
  })

  it('reports unavailable on malformed or schema-mismatched store files', () => {
    const dir = root()
    mkdirSync(join(dir, 'inbox'), { recursive: true })
    writeFileSync(inboxChannelsPath(dir), '{not json', 'utf8')
    expect(readInboxChannels(dir)).toEqual({ state: 'unavailable' })
    writeFileSync(inboxChannelsPath(dir), JSON.stringify({ schemaVersion: 'bogus', entries: [] }), 'utf8')
    expect(readInboxChannels(dir)).toEqual({ state: 'unavailable' })
    writeFileSync(inboxChannelsPath(dir), JSON.stringify({ schemaVersion: INBOX_CHANNELS_SCHEMA, entries: [{ channelId: 'bad' }] }), 'utf8')
    expect(readInboxChannels(dir)).toEqual({ state: 'unavailable' })
    expect(mutateInboxChannels(dir, create())).toEqual({ state: 'unavailable' })
  })
})
