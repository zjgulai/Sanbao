import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import type { InboxMessageWriteRequest } from '../src/appservice/contracts.js'
import { inboxMessagesPath, mutateInboxMessages, readInboxMessages, recordInboxMessageReply, INBOX_MESSAGES_SCHEMA } from '../src/main/inbox/inbox-message-store.js'
import type { InboxChannelType } from '../src/main/inbox/inbox-channel-store.js'

const roots: string[] = []
const root = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'sage-inbox-msg-'))
  roots.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const CHANNELS = new Map<string, InboxChannelType>([['INB-AAAAAAAA', 'feishu'], ['INB-BBBBBBBB', 'wecom']])
const MATTERS = new Set(['MAT-1'])
const deps = {
  knownChannel: (channelId: string) => CHANNELS.get(channelId) ?? null,
  knownMatter: (matterRef: string) => MATTERS.has(matterRef),
}

const record = (over: Partial<Extract<InboxMessageWriteRequest, { kind: 'message-record' }>> = {}): InboxMessageWriteRequest => ({
  kind: 'message-record',
  channelId: 'INB-AAAAAAAA',
  channelType: 'feishu',
  externalId: 'om-msg-001',
  senderName: 'Lillian Li',
  text: 'Stecker wird heiß',
  ...over,
})

const savedId = (outcome: ReturnType<typeof mutateInboxMessages>): { id: string, deduplicated: boolean } => {
  expect(outcome.state).toBe('saved')
  if (outcome.state !== 'saved') throw new Error('unreachable')
  return { id: outcome.id, deduplicated: outcome.deduplicated }
}

const messages = (dir: string) => {
  const read = readInboxMessages(dir)
  if (read.state !== 'read') throw new Error('unreachable')
  return read.messages
}

describe('inbox message store', () => {
  it('reads an absent store as an honest empty read', () => {
    expect(readInboxMessages(root())).toEqual({ state: 'read', messages: [], capturedAt: expect.any(String) })
  })

  it('records a message and dedupes on (channelId, externalId)', () => {
    const dir = root()
    const first = savedId(mutateInboxMessages(dir, record(), deps))
    expect(first.id).toMatch(/^MSG-[A-Z0-9]{8}$/u)
    expect(first.deduplicated).toBe(false)
    const second = savedId(mutateInboxMessages(dir, record(), deps))
    expect(second).toEqual({ id: first.id, deduplicated: true })
    expect(messages(dir)).toHaveLength(1)
    // Same externalId on a different channel is a different message.
    savedId(mutateInboxMessages(dir, record({ channelId: 'INB-BBBBBBBB', channelType: 'wecom' }), deps))
    expect(messages(dir)).toHaveLength(2)
  })

  it('rejects a message on an unknown channel and on a channel-type mismatch', () => {
    const dir = root()
    const missing = mutateInboxMessages(dir, record({ channelId: 'INB-CCCCCCCC' }), deps)
    expect(missing.state).toBe('rejected')
    if (missing.state === 'rejected') expect(missing.code).toBe('channel-not-found')
    const mismatch = mutateInboxMessages(dir, record({ channelId: 'INB-BBBBBBBB', channelType: 'feishu' }), deps)
    expect(mismatch.state).toBe('rejected')
    if (mismatch.state === 'rejected') expect(mismatch.code).toBe('channel-type-mismatch')
    expect(messages(dir)).toHaveLength(0)
  })

  it('marks a message read once and keeps the first timestamp', () => {
    const dir = root()
    const { id } = savedId(mutateInboxMessages(dir, record(), deps))
    savedId(mutateInboxMessages(dir, { kind: 'message-read', messageId: id }, deps))
    const after = messages(dir)[0]
    expect(after?.readAt).not.toBeNull()
    const firstReadAt = after?.readAt
    savedId(mutateInboxMessages(dir, { kind: 'message-read', messageId: id }, deps))
    expect(messages(dir)[0]?.readAt).toBe(firstReadAt)
  })

  it('links a matter only when it exists; null clears the link', () => {
    const dir = root()
    const { id } = savedId(mutateInboxMessages(dir, record(), deps))
    const bad = mutateInboxMessages(dir, { kind: 'message-update', messageId: id, matterRef: 'MAT-404' }, deps)
    expect(bad.state).toBe('rejected')
    if (bad.state === 'rejected') expect(bad.code).toBe('matter-not-found')
    savedId(mutateInboxMessages(dir, {
      kind: 'message-update', messageId: id, matterRef: 'MAT-1',
      assignee: 'Lillian Li', delegatedFrom: 'Wang Min', handoverNote: '已离职交接',
    }, deps))
    const linked = messages(dir)[0]
    expect(linked?.matterRef).toBe('MAT-1')
    expect(linked?.assignee).toBe('Lillian Li')
    expect(linked?.delegatedFrom).toBe('Wang Min')
    // Explicit null clears; absent keys keep their value.
    savedId(mutateInboxMessages(dir, { kind: 'message-update', messageId: id, assignee: null }, deps))
    const cleared = messages(dir)[0]
    expect(cleared?.assignee).toBeNull()
    expect(cleared?.matterRef).toBe('MAT-1')
    expect(cleared?.delegatedFrom).toBe('Wang Min')
    savedId(mutateInboxMessages(dir, { kind: 'message-update', messageId: id, matterRef: null }, deps))
    expect(messages(dir)[0]?.matterRef).toBeNull()
  })

  it('rejects an update with no patch fields and removes a message', () => {
    const dir = root()
    const { id } = savedId(mutateInboxMessages(dir, record(), deps))
    expect(mutateInboxMessages(dir, { kind: 'message-update', messageId: id } as InboxMessageWriteRequest, deps).state).toBe('rejected')
    savedId(mutateInboxMessages(dir, { kind: 'message-remove', messageId: id }, deps))
    expect(messages(dir)).toHaveLength(0)
  })

  it('answers unavailable on a malformed store and never an empty list', () => {
    const dir = root()
    const file = inboxMessagesPath(dir)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, '{"schemaVersion":"bogus","entries":[]}', 'utf8')
    expect(readInboxMessages(dir).state).toBe('unavailable')
    writeFileSync(file, JSON.stringify({ schemaVersion: INBOX_MESSAGES_SCHEMA, entries: [{ messageId: 'nope' }] }), 'utf8')
    expect(readInboxMessages(dir).state).toBe('unavailable')
  })
  it('sanitizes the reply summary before clipping and preserves structured identifiers', () => {
    const dir = root()
    const { id } = savedId(mutateInboxMessages(dir, record({ externalId: 'AGT-005' }), deps))
    const reply = `正常回复 /Users/alice/secret AGT-005 D04-05 A3 ${'x'.repeat(480)}`
    savedId(recordInboxMessageReply(dir, id, reply))
    const row = messages(dir)[0]!
    expect(row.externalId).toBe('AGT-005')
    expect(row.lastReplyText).toContain('正常回复')
    for (const secret of ['/Users/alice/secret', 'AGT-005', 'D04-05', 'A3']) expect(row.lastReplyText).not.toContain(secret)
    expect(row.lastReplyText!.length).toBeLessThanOrEqual(500)
    const disk = readFileSync(inboxMessagesPath(dir), 'utf8')
    expect(disk).toContain('AGT-005')
    expect(disk).not.toContain('/Users/alice/secret')
    savedId(recordInboxMessageReply(dir, id, `${'x'.repeat(496)} AGT-005`))
    expect(messages(dir)[0]!.lastReplyText).not.toContain(' AG')
    expect(messages(dir)[0]!.lastReplyText!.length).toBeLessThanOrEqual(500)
  })

})
