import { describe, expect, it } from 'vitest'
import { createRemoteApprovalTokenStore, REMOTE_APPROVAL_TTL_MS } from '../src/main/inbox/remote-hmac-approval.js'
import { rememberImSenderCandidate, authenticateImSenderMessage, verifiedImSenderOf } from '../src/main/inbox/im-sender-evidence.js'

const binding = { channelId: 'INB-test0001', principalId: 'ou-approved', matterId: 'matter:local', requestId: 'req-1', fingerprint: 'tool:price:asked-1' }

describe('Wave 5 remote approval provenance and one-use HMAC', () => {
  it('does not convert parsed or cloned sender data into an authenticated principal', () => {
    const message = { externalId: 'msg-1', senderName: 'Approved owner', text: '/approve token' }
    expect(verifiedImSenderOf(message)).toBeNull()
    rememberImSenderCandidate(message, 'ou-approved')
    expect(verifiedImSenderOf(message)).toBeNull()
    expect(authenticateImSenderMessage(message, binding.channelId, 'feishu')).toBe(true)
    expect(verifiedImSenderOf(message)).toMatchObject({ principalId: 'ou-approved', channelId: binding.channelId })
    expect(verifiedImSenderOf({ ...message, principalId: 'ou-approved' } as typeof message)).toBeNull()
  })

  it('binds the token to channel, exact principal and current pending-card fingerprint', () => {
    const store = createRemoteApprovalTokenStore()
    const issued = store.issue(binding)!
    expect(issued.token).not.toContain(binding.principalId)
    expect(issued.token).not.toContain(binding.matterId)
    expect(store.consume(issued.token, 'INB-other', binding.principalId, binding.fingerprint)).toBeNull()
    expect(store.consume(issued.token, binding.channelId, 'ou-other', binding.fingerprint)).toBeNull()
    expect(store.consume(issued.token, binding.channelId, binding.principalId, 'tool:another')).toBeNull()
    expect(store.consume(issued.token, binding.channelId, binding.principalId, binding.fingerprint)).toMatchObject({ binding })
    expect(store.consume(issued.token, binding.channelId, binding.principalId, binding.fingerprint)).toBeNull()
  })

  it('rejects expired and tampered tokens and cannot replay across a new boot', () => {
    let nowMs = 1_000_000
    const store = createRemoteApprovalTokenStore({ nowMs: () => nowMs })
    const token = store.issue(binding)!.token
    const altered = token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A')
    expect(store.inspect(altered, binding.channelId, binding.principalId)).toBeNull()
    expect(createRemoteApprovalTokenStore().inspect(token, binding.channelId, binding.principalId)).toBeNull()
    nowMs += REMOTE_APPROVAL_TTL_MS
    expect(store.inspect(token, binding.channelId, binding.principalId)).toBeNull()
  })

  it('revokes matter tokens and clears all boot-owned authority references', () => {
    const store = createRemoteApprovalTokenStore()
    const first = store.issue(binding)!.token
    const other = store.issue({ ...binding, matterId: 'matter:other' })!.token
    store.revokeMatter(binding.matterId)
    expect(store.inspect(first, binding.channelId, binding.principalId)).toBeNull()
    expect(store.inspect(other, binding.channelId, binding.principalId)).not.toBeNull()
    store.clear()
    expect(store.inspect(other, binding.channelId, binding.principalId)).toBeNull()
  })
})
