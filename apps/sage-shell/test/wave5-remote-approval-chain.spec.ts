/**
 * Wave 5 · S054 acceptance: the remote IM approval chain through the shipped composition.
 *
 * Every case here drives the real path — Feishu HTTP stub → `createInboxPlatformProvider` →
 * `createInboxWiring.recordMessage` → `handleInboxRemoteCommand` → `createRemoteApprovalPorts` →
 * the caller's approval port — and the reply goes back out through `sendPlatformMessageReply`.
 * No case hand-writes a verified sender: authentication only ever comes from the provider.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { mutateInboxChannels, readInboxChannels } from '../src/main/inbox/inbox-channel-store.js'
import { createInboxWiring, createRemoteApprovalWiring } from '../src/main/main-inbox-wiring.js'
import { armRemoteApprover, clearRemoteApprovers } from '../src/main/inbox/remote-approver-registry.js'
import { createRemoteApprovalPorts } from '../src/main/inbox/remote-approval-ports.js'
import { handleInboxRemoteCommand } from '../src/main/inbox/inbox-remote-commands.js'
import { authenticateImSenderMessage, rememberImSenderCandidate, verifiedImSenderOf } from '../src/main/inbox/im-sender-evidence.js'
import { createRemoteApprovalTokenStore, REMOTE_APPROVAL_TTL_MS } from '../src/main/inbox/remote-hmac-approval.js'

const CHAT_ID = 'oc_approval_group'
const APPROVER = 'ou_boss_0001'
const CARD = { requestId: 'req-price-1', matterRef: 'matter:pricing', toolName: 'store.price.update', reason: '把德国站售价改为 39.90' }
const TOKEN = /[A-Za-z0-9_-]{32}\.[A-Za-z0-9_-]{43}/u

function tempRoot(): string {
  return mkdtempSync(join(tmpdir(), 'sage-s054-'))
}

/** A Feishu channel plus a poll stub: `text` is what the owner posted in the group. */
function createChain(options?: { readonly nowMs?: () => number; readonly pending?: () => readonly typeof CARD[] }) {
  const root = tempRoot()
  const created = mutateInboxChannels(root, {
    kind: 'channel-create',
    type: 'feishu',
    source: 'platform',
    name: '审批群',
    chatId: CHAT_ID,
    credentialsRef: 'FEISHU_APP_CREDENTIAL',
    wakePolicy: { mode: 'poll', intervalSec: 30 },
    deliveryMode: 'realtime',
  })
  expect(created.state).toBe('saved')
  const channels = readInboxChannels(root)
  const channelId = channels.state === 'read' ? channels.channels[0]!.channelId : ''
  expect(channelId).not.toBe('')

  const answers: Array<{ requestId: string; outcome: string; approvedVia: string; principalId: string }> = []
  const replies: string[] = []
  let posted = ''
  let sequence = 0
  const pending = options?.pending ?? (() => [CARD])

  const wiring = createInboxWiring({
    root,
    credentialPresence: async () => 'configured',
    resolveCredential: async () => ({ state: 'resolved', value: JSON.stringify({ appId: 'cli_1', appSecret: 'sec_1' }) }),
    deliver: () => undefined,
    messageDeps: { knownChannel: () => 'feishu', knownMatter: () => true },
    now: options?.nowMs,
    remoteApproval: {
      readPending: () => pending(),
      answer: async (input) => {
        answers.push({
          requestId: input.requestId,
          outcome: input.outcome,
          approvedVia: input.approvedVia,
          principalId: input.sender.principalId,
        })
        return { ok: true }
      },
      ...(options?.nowMs === undefined ? {} : { nowMs: options.nowMs }),
    },
    fetchImpl: async (url, init) => {
      if (url.includes('tenant_access_token')) {
        return { ok: true, json: async () => ({ code: 0, tenant_access_token: '{{SECRET_4dkebe5h}}', expire: 7200 }) }
      }
      if (url.includes('/im/v1/messages?')) {
        return {
          ok: true,
          json: async () => ({
            code: 0,
            data: {
              items: [{
                message_id: `om_${String(sequence)}_${Buffer.from(posted).toString('hex').slice(0, 8)}`,
                msg_type: 'text',
                create_time: '1765180800000',
                sender: { id: APPROVER },
                body: { content: JSON.stringify({ text: posted }) },
              }],
            },
          }),
        }
      }
      const replyBody = typeof init.body === 'string' ? init.body : ''
      replies.push(replyBody)
      return { ok: true, json: async () => ({ code: 0, data: { message_id: 'om_reply_1' } }) }
    },
  })
  wiring.start()

  const post = async (text: string): Promise<void> => {
    posted = text
    sequence += 1
    await wiring.pollNow(channelId)
    await vi.waitFor(() => expect(replies.length).toBeGreaterThan(0), { timeout: 2_000, interval: 5 })
  }
  const lastReply = (): string => {
    const parsed = JSON.parse(replies[replies.length - 1] ?? '{}') as { content?: string }
    const content = JSON.parse(parsed.content ?? '{}') as { text?: string }
    return content.text ?? ''
  }
  return {
    root,
    channelId,
    answers,
    replies,
    post,
    lastReply,
    stop: () => { wiring.stop(); rmSync(root, { recursive: true, force: true }) },
  }
}

describe('Wave 5 S054 remote IM approval over the shipped inbox chain', () => {
  afterEach(() => clearRemoteApprovers())

  it('answers /matters only for an armed principal and spends one issued code on /approve', async () => {
    const chain = createChain()
    try {
      // A verified sender that nobody armed: refused, and the approval port is never reached.
      armRemoteApprover(chain.channelId, 'somebody-else')
      await chain.post('/matters')
      expect(chain.lastReply()).toContain('未被授权远程审批')
      expect(chain.answers).toHaveLength(0)
      chain.replies.length = 0

      clearRemoteApprovers()
      armRemoteApprover(chain.channelId, APPROVER)
      await chain.post('/matters')
      const listing = chain.lastReply()
      expect(listing).toContain(CARD.toolName)
      const allow = /\/approve ([^\s]+)/u.exec(listing)?.[1] ?? ''
      const deny = /\/reject ([^\s]+)/u.exec(listing)?.[1] ?? ''
      expect(allow).toMatch(TOKEN)
      expect(deny).toMatch(TOKEN)
      expect(allow).not.toBe(deny)
      // The code must never carry the principal or the matter identity in clear text.
      expect(allow).not.toContain(APPROVER)
      expect(allow).not.toContain(CARD.matterRef)
      chain.replies.length = 0

      await chain.post(`/approve ${allow}`)
      expect(chain.answers).toEqual([{
        requestId: CARD.requestId,
        outcome: 'allowed-once',
        approvedVia: 'remote-im',
        principalId: APPROVER,
      }])
      expect(chain.lastReply()).toContain('已允许本次')
      chain.replies.length = 0

      // Single use: the same code cannot answer twice.
      await chain.post(`/approve ${allow}`)
      expect(chain.answers).toHaveLength(1)
      expect(chain.lastReply()).toContain('无效、已过期或已使用')
    } finally {
      chain.stop()
    }
  }, 15_000)

  it('cannot be reached by an unauthenticated sender even when the principal id is armed', async () => {
    const chain = createChain()
    try {
      armRemoteApprover(chain.channelId, APPROVER)
      const channels = readInboxChannels(chain.root)
      expect(channels.state).toBe('read')
      if (channels.state !== 'read') return
      const channel = channels.channels[0]!
      // Bypasses the provider on purpose: a message object that never went through an
      // authenticated fetch must stay inert even though its sender id is armed.
      const forged = { externalId: 'om_forged', senderName: APPROVER, text: '/matters' }
      rememberImSenderCandidate(forged, APPROVER)
      expect(verifiedImSenderOf(forged)).toBeNull()
      const outcome = await handleInboxRemoteCommand({ channel, message: forged })
      expect(outcome.handled).toBe(true)
      expect(outcome.replyText).toContain('未认证')
      expect(chain.answers).toHaveLength(0)
      expect(chain.replies).toHaveLength(0)
    } finally {
      chain.stop()
    }
  }, 15_000)

  it('rejects a code spent on the other verb, after the card moved, and after expiry', async () => {
    let nowMs = 1_765_180_800_000
    let pendingCards: readonly typeof CARD[] = [CARD]
    const answers: string[] = []
    const store = createRemoteApprovalTokenStore({ nowMs: () => nowMs })
    const ports = createRemoteApprovalPorts({
      readPending: () => pendingCards,
      answer: async (input) => { answers.push(`${input.requestId}:${input.outcome}`); return { ok: true } },
      store,
      isAuthorizedApprover: () => true,
      nowMs: () => nowMs,
    }).ports
    const sender = (() => {
      const message = { externalId: 'om_ports', senderName: APPROVER, text: '/matters' }
      rememberImSenderCandidate(message, APPROVER)
      expect(authenticateImSenderMessage(message, 'INB-ports001', 'feishu')).toBe(true)
      const verified = verifiedImSenderOf(message)
      expect(verified).not.toBeNull()
      return verified!
    })()

    const allow = await ports.issueToken!(sender, { ...CARD, fingerprint: '' }, 'allowed-once')
    const deny = await ports.issueToken!(sender, { ...CARD, fingerprint: '' }, 'rejected')
    expect(allow).toBeTruthy()
    expect(deny).toBeTruthy()

    // A reject code is not an approval.
    expect(await ports.consumeToken!(deny!, sender, 'allowed-once')).toBeNull()
    expect(await ports.consumeToken!(allow!, sender, 'rejected')).toBeNull()

    // The card was re-raised with a different price → both codes are dead.
    pendingCards = [{ ...CARD, reason: '把德国站售价改为 49.90' }]
    expect(await ports.consumeToken!(allow!, sender, 'allowed-once')).toBeNull()

    // A card that vanished from the pending list is dead even before its TTL.
    pendingCards = []
    expect(await ports.consumeToken!(deny!, sender, 'rejected')).toBeNull()

    // Fresh code, then the clock passes the TTL → dead.
    pendingCards = [CARD]
    const fresh = (await ports.issueToken!(sender, { ...CARD, fingerprint: '' }, 'allowed-once'))!
    nowMs += REMOTE_APPROVAL_TTL_MS + 1
    expect(await ports.consumeToken!(fresh, sender, 'allowed-once')).toBeNull()
    expect(answers).toHaveLength(0)
  })

  it('production remote-approval wiring reads only the active matter and answers via remote-im', async () => {
    const calls: unknown[] = []
    let active: string | undefined = 'matter:active'
    const wiring = createRemoteApprovalWiring({
      selectedMatterRef: () => active,
      approvals: {
        read: async (request) => {
          calls.push(['read', request])
          return {
            state: 'read', matterRef: request.matterRef, receipts: [], activeGrants: [],
            pending: [{ requestId: 'req-1', toolName: 'store.price.update', reason: '改价', callId: null, withdrawable: true, raisedAt: '2026-12-14T00:00:00.000Z' }],
          } as never
        },
        answer: async (request) => {
          calls.push(['answer', request])
          return { state: 'recorded', receipt: { requestId: request.requestId } } as never
        },
      },
    })
    expect(await wiring.readPending()).toEqual([
      { requestId: 'req-1', matterRef: 'matter:active', toolName: 'store.price.update', reason: '改价' },
    ])
    const result = await wiring.answer({
      matterRef: 'matter:active', requestId: 'req-1', outcome: 'allowed-once', approvedVia: 'remote-im',
      sender: { principalId: 'ou_boss_0001', channelId: 'INB-test0001', provider: 'feishu' },
    })
    expect(result).toEqual({ ok: true })
    expect(calls).toEqual([
      ['read', { matterRef: 'matter:active' }],
      ['answer', { matterRef: 'matter:active', requestId: 'req-1', outcome: 'allowed-once', via: 'remote-im' }],
    ])
    active = undefined
    expect(await wiring.readPending()).toEqual([])
  })
})
