/**
 * S054: which IM principals may answer approvals remotely.
 *
 * Verified sender and authorized approver are two different facts. A provider proves the sender
 * authenticated; this registry records that the human at the desktop armed that specific
 * principal. Without both, a remote approval is impossible.
 *
 * The grant is deliberately memory-bound to this boot, the same shape as the mobile approval
 * bridge pairing (`mintPairing`): a restart re-arms nothing. Persisting an approval right next to
 * the channel config would put a credential-equivalent grant into `inbox/channels.json`, which is
 * readable by anything running as this user and is not what the ticket asked for.
 */
import type { VerifiedImSender } from './im-sender-evidence.js'

const SAFE_PRINCIPAL = /^[A-Za-z0-9:._-]{1,128}$/u
const SAFE_CHANNEL = /^[A-Za-z0-9:._-]{1,128}$/u
const MAX_APPROVERS_PER_CHANNEL = 8

const armed = new Map<string, Set<string>>()

export function armRemoteApprover(channelId: string, principalId: string): boolean {
  if (!SAFE_CHANNEL.test(channelId) || !SAFE_PRINCIPAL.test(principalId)) return false
  const existing = armed.get(channelId)
  if (existing !== undefined && existing.size >= MAX_APPROVERS_PER_CHANNEL && !existing.has(principalId)) {
    return false
  }
  const bucket = existing ?? new Set<string>()
  bucket.add(principalId)
  armed.set(channelId, bucket)
  return true
}

export function revokeRemoteApprover(channelId: string, principalId?: string): void {
  if (principalId === undefined) {
    armed.delete(channelId)
    return
  }
  const bucket = armed.get(channelId)
  if (bucket === undefined) return
  bucket.delete(principalId)
  if (bucket.size === 0) armed.delete(channelId)
}

export function isArmedRemoteApprover(sender: VerifiedImSender): boolean {
  return armed.get(sender.channelId)?.has(sender.principalId) === true
}

/** Armed principal ids for one channel. Never call this from a renderer-facing path. */
export function armedRemoteApprovers(channelId: string): readonly string[] {
  const bucket = armed.get(channelId)
  return bucket === undefined ? [] : [...bucket]
}

export function clearRemoteApprovers(): void {
  armed.clear()
}
