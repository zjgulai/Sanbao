import { describe, expect, it } from 'vitest'

import type { InboxChannelRecord } from '../src/main/inbox/inbox-channel-store.js'
import { createInboxArrivalDelivery } from '../src/main/inbox/inbox-delivery.js'
import type { InboxInboundMessage } from '../src/main/inbox/inbox-poller.js'

const channel = (deliveryMode: InboxChannelRecord['deliveryMode']): InboxChannelRecord => ({
  channelId: 'INB-AAAAAAAA',
  type: 'feishu',
  source: 'file',
  name: '产品群',
  chatId: null,
  credentialsRef: null,
  wakePolicy: { mode: 'poll', intervalSec: 300 },
  deliveryMode,
  status: 'active',
  lastPollAt: null,
  lastError: null,
  createdAt: '2026-11-14T00:00:00.000Z',
  updatedAt: '2026-11-14T00:00:00.000Z',
})

const message = (externalId: string, senderName = 'Lillian Li', text = 'Stecker wird heiß'): InboxInboundMessage => ({
  externalId, senderName, text,
})

function harness() {
  const delivered: Array<{ category: string, kind: string, title: string, body: string }> = []
  const deliver = createInboxArrivalDelivery({
    deliver: (input) => { delivered.push(input) },
  })
  return { deliver, delivered }
}

describe('inbox arrival delivery (F13)', () => {
  it('realtime delivers one notice per message with channel and sender in the title', () => {
    const { deliver, delivered } = harness()
    deliver(channel('realtime'), [message('om-1'), message('om-2', 'Wang Min', '请查收')])
    expect(delivered).toEqual([
      { category: 'needsAction', kind: 'task', title: '产品群 · Lillian Li', body: 'Stecker wird heiß' },
      { category: 'needsAction', kind: 'task', title: '产品群 · Wang Min', body: '请查收' },
    ])
  })

  it('digest folds the whole poll batch into a single notice', () => {
    const { deliver, delivered } = harness()
    deliver(channel('digest'), [message('om-1'), message('om-2', 'Wang Min', '请查收')])
    expect(delivered).toHaveLength(1)
    expect(delivered[0]?.title).toBe('产品群 收到 2 条新消息')
    expect(delivered[0]?.body).toContain('Lillian Li：Stecker wird heiß')
    expect(delivered[0]?.body).toContain('Wang Min：请查收')
  })

  it('silent delivers nothing — the ledger already recorded the arrivals', () => {
    const { deliver, delivered } = harness()
    deliver(channel('silent'), [message('om-1')])
    expect(delivered).toHaveLength(0)
  })

  it('an empty arrival batch never notifies regardless of mode', () => {
    const { deliver, delivered } = harness()
    deliver(channel('realtime'), [])
    deliver(channel('digest'), [])
    expect(delivered).toHaveLength(0)
  })

  it('clamps oversized message text to the notification body bound', () => {
    const { deliver, delivered } = harness()
    deliver(channel('realtime'), [message('om-1', 'A', 'x'.repeat(500))])
    expect(delivered[0]?.body.length).toBeLessThanOrEqual(201)
    expect(delivered[0]?.body.endsWith('…')).toBe(true)
  })
  it.each(['realtime', 'digest'] as const)('sanitizes %s notification title and body before clipping', (mode) => {
    const { deliver, delivered } = harness()
    const sensitive = '/Users/alice/secret AGT-005 D04-05 A3'
    deliver({ ...channel(mode), name: `渠道 ${sensitive}` }, [message('AGT-005', `卖家 ${sensitive}`, `正常正文 ${sensitive}`)])
    expect(delivered).toHaveLength(1)
    for (const value of [delivered[0]!.title, delivered[0]!.body]) {
      for (const secret of ['/Users/alice/secret', 'AGT-005', 'D04-05', 'A3']) expect(value).not.toContain(secret)
    }
    expect(delivered[0]!.body).toContain('正常正文')
    expect(delivered[0]!.body).toContain('[REDACTED]')
  })

  it('sanitizes a complete message before its body is clipped', () => {
    const { deliver, delivered } = harness()
    deliver(channel('realtime'), [message('om-clip', '卖家', `${'x'.repeat(197)} AGT-005`)])
    expect(delivered[0]!.body).not.toContain(' AG')
    expect(delivered[0]!.body).toHaveLength(201)
    expect(delivered[0]!.body.endsWith('…')).toBe(true)
  })

})
