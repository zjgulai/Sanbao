/** A13 at the wiring seam: a file-source channel receives a dropped JSON file and the
 *  shipped wiring turns it into one ledger record plus one delivery — the ticket's
 *  acceptance line. Deterministic clock; no real timers. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { INBOX_CHANNELS_SCHEMA, inboxChannelsPath, mutateInboxChannels, readInboxChannels } from '../src/main/inbox/inbox-channel-store.js'
import { readInboxMessages } from '../src/main/inbox/inbox-message-store.js'
import { createInboxWiring } from '../src/main/main-inbox-wiring.js'

const roots: string[] = []
const root = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'sage-inbox-a13-'))
  roots.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function harness(dir: string) {
  let clock = 1_000_000
  const delivered: Array<{ title: string, body: string }> = []
  const wiring = createInboxWiring({
    root: dir,
    // Proves the file source never asks for credentials: 'missing' would fail a platform channel.
    credentialPresence: async () => 'missing',
    deliver: (input) => { delivered.push({ title: input.title, body: input.body }) },
    messageDeps: {
      knownChannel: (channelId) => {
        const channels = readInboxChannels(dir)
        return channels.state === 'read' ? channels.channels.find((entry) => entry.channelId === channelId)?.type ?? null : null
      },
      knownMatter: () => false,
    },
    now: () => clock,
  })
  return { wiring, delivered, advance: (ms: number) => { clock += ms } }
}

function createChannel(dir: string): string {
  const outcome = mutateInboxChannels(dir, {
    kind: 'channel-create',
    type: 'feishu',
    name: '产品讨论群',
    credentialsRef: null,
    wakePolicy: { mode: 'poll', intervalSec: 30 },
    deliveryMode: 'realtime',
  })
  expect(outcome.state).toBe('saved')
  if (outcome.state !== 'saved') throw new Error('unreachable')
  return outcome.id
}

function dropFile(dir: string, channelId: string, name: string, body: unknown): void {
  const dropDir = join(dir, 'inbox', 'drop', channelId)
  mkdirSync(dropDir, { recursive: true })
  writeFileSync(join(dropDir, name), typeof body === 'string' ? body : JSON.stringify(body), 'utf8')
}

describe('A13: file source end to end', () => {
  it('records one message and delivers one notification for a dropped JSON file', async () => {
    const dir = root()
    const channelId = createChannel(dir)
    dropFile(dir, channelId, 'om-1.json', { externalId: 'om-1', senderName: '林岸', text: '新品上架确认' })
    const { wiring, delivered, advance } = harness(dir)
    wiring.start()
    await wiring.tick()
    // First sight only arms the channel; the first fetch happens one interval later.
    const before = readInboxMessages(dir)
    expect(before.state === 'read' ? before.messages.length : -1).toBe(0)
    advance(30_000)
    await wiring.tick()

    const messages = readInboxMessages(dir)
    expect(messages.state).toBe('read')
    if (messages.state !== 'read') return
    expect(messages.messages).toHaveLength(1)
    expect(messages.messages[0]).toMatchObject({
      channelId, channelType: 'feishu', externalId: 'om-1', senderName: '林岸', text: '新品上架确认', matterRef: null,
    })
    expect(delivered).toEqual([{ title: '产品讨论群 · 林岸', body: '新品上架确认' }])
    const channel = readInboxChannels(dir)
    expect(channel.state === 'read' ? channel.channels[0] : undefined).toMatchObject({ status: 'active', lastError: null })

    // The file stays in place; the next poll refetches it and dedupe keeps the ledger at one
    // row with no second notification.
    advance(30_000)
    await wiring.tick()
    const again = readInboxMessages(dir)
    expect(again.state === 'read' ? again.messages.length : -1).toBe(1)
    expect(delivered).toHaveLength(1)
    wiring.stop()
  })

  it('names a malformed drop file in lastError and never delivers it', async () => {
    const dir = root()
    const channelId = createChannel(dir)
    dropFile(dir, channelId, 'broken.json', '{"externalId": ""}')
    const { wiring, delivered, advance } = harness(dir)
    wiring.start()
    await wiring.tick()
    advance(30_000)
    await wiring.tick()
    const channel = readInboxChannels(dir)
    expect(channel.state === 'read' ? channel.channels[0] : undefined).toMatchObject({
      status: 'error', lastError: 'inbox-drop-file-invalid',
    })
    expect(delivered).toEqual([])
    wiring.stop()
  })

  it('keeps the credential gate for platform-source channels', async () => {
    const dir = root()
    mkdirSync(join(dir, 'inbox'), { recursive: true })
    writeFileSync(inboxChannelsPath(dir), JSON.stringify({
      schemaVersion: INBOX_CHANNELS_SCHEMA,
      entries: [{
        channelId: 'INB-PLATFORM', type: 'feishu', source: 'platform', name: '平台渠道', credentialsRef: null,
        wakePolicy: { mode: 'poll', intervalSec: 30 }, deliveryMode: 'realtime', status: 'active',
        lastPollAt: null, lastError: null, createdAt: '2026-11-19T00:00:00.000Z', updatedAt: '2026-11-19T00:00:00.000Z',
      }],
    }), 'utf8')
    const { wiring, advance } = harness(dir)
    wiring.start()
    await wiring.tick()
    advance(30_000)
    await wiring.tick()
    const channel = readInboxChannels(dir)
    expect(channel.state === 'read' ? channel.channels[0] : undefined).toMatchObject({
      status: 'error', lastError: 'credentials-missing',
    })
    wiring.stop()
  })
})
