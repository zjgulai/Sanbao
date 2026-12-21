/**
 * Figma F13 (帧 51/52): per-channel delivery policy for newly recorded inbox arrivals.
 *
 * The poller reports WHICH messages are new; this module decides HOW they reach the
 * user, per `channel.deliveryMode`:
 *
 *   realtime → one notice per message
 *   digest   → one notice per poll pass ("渠道收到 N 条新消息")
 *   silent   → nothing — the message ledger already recorded them
 *
 * Every notice rides the shared `notificationDelivery.deliver` path, so the preference
 * matrix, DND window and in-app ledger semantics stay identical to every other producer.
 * `wakePolicy` (poll cadence) and `deliveryMode` (arrival delivery) stay orthogonal —
 * this file only owns the delivery half.
 */
import { sanitizeSellerOutputText } from '../domain/seller-output-guard.js'

import type { InboxChannelRecord } from './inbox-channel-store.js'
import type { InboxInboundMessage } from './inbox-poller.js'

export interface InboxArrivalDeliveryDeps {
  /** The shared delivery fan-out — `notificationDelivery.deliver`. */
  readonly deliver: (input: {
    readonly category: 'needsAction'
    readonly kind: 'task'
    readonly title: string
    readonly body: string
  }) => void
}

const clip = (text: string): string => (text.length > 200 ? `${text.slice(0, 200)}…` : text)

export function createInboxArrivalDelivery(deps: InboxArrivalDeliveryDeps) {
  return (channel: InboxChannelRecord, arrived: readonly InboxInboundMessage[]): void => {
    if (channel.deliveryMode === 'silent' || arrived.length === 0) return
    if (channel.deliveryMode === 'digest') {
      deps.deliver({
        category: 'needsAction', kind: 'task',
        title: sanitizeSellerOutputText(`${channel.name} 收到 ${String(arrived.length)} 条新消息`),
        body: clip(sanitizeSellerOutputText(arrived.map((message) => `${message.senderName}：${message.text}`).join('\n'))),
      })
      return
    }
    for (const message of arrived) {
      deps.deliver({
        category: 'needsAction', kind: 'task',
        title: sanitizeSellerOutputText(`${channel.name} · ${message.senderName}`),
        body: clip(sanitizeSellerOutputText(message.text)),
      })
    }
  }
}
