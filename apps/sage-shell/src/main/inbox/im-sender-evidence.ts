import type { InboxInboundMessage } from './inbox-poller.js'

export interface VerifiedImSender {
  readonly principalId: string
  readonly channelId: string
  readonly provider: 'feishu' | 'dingtalk' | 'wecom' | 'telegram'
}
const candidates = new WeakMap<InboxInboundMessage, string>()
const authenticated = new WeakMap<InboxInboundMessage, VerifiedImSender>()

/** Parsing is not authentication. The candidate stays private until the carrier proves its source. */
export function rememberImSenderCandidate(message: InboxInboundMessage, principalId: unknown): void {
  if (typeof principalId === 'string' && /^[A-Za-z0-9:._-]{1,128}$/u.test(principalId)) candidates.set(message, principalId)
}

/** Called only after an authenticated official API, WebSocket peer or body-bound signature succeeds. */
export function authenticateImSenderMessage(message: InboxInboundMessage, channelId: string, provider: VerifiedImSender['provider']): boolean {
  const principalId = candidates.get(message)
  if (!principalId || !channelId || channelId.length > 128) return false
  authenticated.set(message, Object.freeze({ principalId, channelId, provider }))
  return true
}

export function verifiedImSenderOf(message: InboxInboundMessage): VerifiedImSender | null {
  return authenticated.get(message) ?? null
}
