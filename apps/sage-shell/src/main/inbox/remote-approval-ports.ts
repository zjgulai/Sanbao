/**
 * S054: the remote-approval ports the inbox command dispatcher consumes.
 *
 * Composition only — this is what turns "an authenticated stranger asked nicely" into a decision
 * the existing approval writer accepts:
 *   1. the principal must be armed this boot (`remote-approver-registry`);
 *   2. every code binds (channel, principal, matter, request, card-fingerprint|verb);
 *   3. the card is re-read live and its fingerprint recomputed at spend time, so a re-raised
 *      approval, a swapped outcome verb, an expiry or a second use all fail closed;
 *   4. the answer goes through the caller's approval port, which stays the single writer.
 */
import { createHash } from 'node:crypto'
import { createRemoteApprovalTokenStore } from './remote-hmac-approval.js'
import { isArmedRemoteApprover } from './remote-approver-registry.js'
import type { VerifiedImSender } from './im-sender-evidence.js'
import type { InboxRemoteApprovalItem, InboxRemoteApprovalPorts } from './inbox-remote-commands.js'
import type { RemoteApprovalOutcomeVerb } from './remote-approval-types.js'

export type { RemoteApprovalOutcomeVerb } from './remote-approval-types.js'

/** Anything on the pending card whose change means "this is a different request". */
export interface RemoteApprovalCard {
  readonly requestId: string
  readonly matterRef: string
  readonly toolName: string
  readonly reason: string | null
}

export interface RemoteApprovalAnswerInput {
  readonly matterRef: string
  readonly requestId: string
  readonly outcome: RemoteApprovalOutcomeVerb
  readonly approvedVia: 'remote-im'
  readonly sender: VerifiedImSender
}

export interface RemoteApprovalAnswerResult {
  readonly ok: boolean
  readonly code?: string
}

type TokenStore = ReturnType<typeof createRemoteApprovalTokenStore>
const MAX_LISTED = 16

function digest(parts: readonly string[]): string {
  return createHash('sha256').update(parts.join('\n'), 'utf8').digest('hex')
}

/** The fingerprint covers the card content AND the intended verb, so a reject code can never be
 *  spent on `/approve`, and a card re-raised with a different tool or reason invalidates both. */
export function remoteApprovalFingerprint(card: RemoteApprovalCard, outcome: RemoteApprovalOutcomeVerb): string {
  return digest(['remote-approval-v1', card.matterRef, card.requestId, card.toolName, card.reason ?? '', outcome])
}

export function createRemoteApprovalPorts(deps: {
  readonly readPending: () => Promise<readonly RemoteApprovalCard[]> | readonly RemoteApprovalCard[]
  readonly answer: (input: RemoteApprovalAnswerInput) => Promise<RemoteApprovalAnswerResult> | RemoteApprovalAnswerResult
  readonly store?: TokenStore
  readonly isAuthorizedApprover?: (sender: VerifiedImSender) => boolean
  readonly nowMs?: () => number
}): { readonly ports: InboxRemoteApprovalPorts; readonly revokeMatter: (matterId: string) => void; readonly clear: () => void } {
  const store = deps.store ?? createRemoteApprovalTokenStore(
    deps.nowMs === undefined ? undefined : { nowMs: deps.nowMs },
  )
  const findCard = (
    cards: readonly RemoteApprovalCard[],
    matterRef: string,
    requestId: string,
  ): RemoteApprovalCard | null =>
    cards.find((card) => card.matterRef === matterRef && card.requestId === requestId) ?? null

  return {
    ports: {
      isAuthorizedApprover: deps.isAuthorizedApprover ?? isArmedRemoteApprover,
      listPending: async (): Promise<readonly InboxRemoteApprovalItem[]> => {
        const cards = await deps.readPending()
        return cards.slice(0, MAX_LISTED)
          .map((card) => ({ ...card, fingerprint: remoteApprovalFingerprint(card, 'allowed-once') }))
      },
      issueToken: async (sender, item, outcome) => {
        // Re-derived from the live card, never from the listing handed to us: a stale listing
        // cannot mint a code for a request that has already moved on.
        const card = findCard(await deps.readPending(), item.matterRef, item.requestId)
        if (card === null) return null
        const issued = store.issue({
          channelId: sender.channelId,
          principalId: sender.principalId,
          matterId: card.matterRef,
          requestId: card.requestId,
          fingerprint: remoteApprovalFingerprint(card, outcome),
        })
        return issued === null ? null : issued.token
      },
      consumeToken: async (token, sender, outcome) => {
        const seen = store.inspect(token, sender.channelId, sender.principalId)
        if (seen === null) return null
        const card = findCard(await deps.readPending(), seen.binding.matterId, seen.binding.requestId)
        if (card === null) return null
        if (seen.binding.fingerprint !== remoteApprovalFingerprint(card, outcome)) return null
        const spent = store.consume(token, sender.channelId, sender.principalId, seen.binding.fingerprint)
        if (spent === null) return null
        return { ...card, fingerprint: remoteApprovalFingerprint(card, outcome) }
      },
      answer: (input) => deps.answer({
        matterRef: input.matterRef,
        requestId: input.requestId,
        outcome: input.outcome,
        approvedVia: 'remote-im',
        sender: input.sender,
      }),
    },
    revokeMatter: (matterId: string) => store.revokeMatter(matterId),
    clear: () => store.clear(),
  }
}
