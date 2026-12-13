/** Ticket 021 (FW-014, US-085~089): one query, two sections — and the read surface stays read.
 *
 * What each section is, per the evidence:
 *
 * - **Matters** match locally over the records Sage already holds (converted drafts: the goal as
 *   the title plus its key attributes). No store is added, no projection is activated.
 * - **Sessions** go to the base's own `sessionQuery` search through the Host: one page of at
 *   most 50 hits with an opaque continuation cursor, filtered to visible and remotely allowed
 *   sessions. Main passes the cursor through and never synthesizes a page.
 * - **The engine's absence is its own state**: the controller's first act is `ctx.get('sessionQuery')`
 *   — when that is missing the answer is `unavailable` with its code, and this module keeps it
 *   apart from an empty result list, in both directions (US-087).
 * - **Nothing here writes**: no session creation, no prompt, no follow, no page read — the hits are
 *   text a surface may show; opening a session is never this act (US-088).
 */
import type {
  SearchExpertHit,
  SearchInboxHit,
  SearchKnowledgeHit,
  SearchMatterHit,
  SearchOutcome,
  SearchSessionsSection,
} from '../../appservice/contracts.js'
import { isRecord } from '../../base/record.js'
import { asBridgeAnswer, type BridgeCaller } from '../runtime/bridge-answer.js'

const MAX_QUERY_CHARS = 500

export interface MatterSearchFact {
  readonly matterRef: string
  readonly goal: string
  readonly deliverable: string
  readonly responsibility: string
}

export interface SearchDeps {
  readonly callBridge: BridgeCaller
  /** The local records one query may match: converted-draft facts, newest first. */
  readonly listMatterFacts: () => readonly MatterSearchFact[]
  /** Internal/child sessions (e.g., side-chats or scratch sub-runs) excluded from search hits. */
  readonly excludeSessionIds?: () => ReadonlySet<string>
  /** BC-10: unified backend search over full-text KB chunks & Repo Wiki, custom experts, and inbox messages. */
  readonly recallKnowledge?: (query: string, limit: number) => readonly SearchKnowledgeHit[]
  readonly customExperts?: () => readonly { readonly expertId: string; readonly name: string; readonly role: string; readonly duty?: string }[]
  readonly inboxMessages?: () => readonly {
    readonly messageId: string
    readonly senderName: string
    readonly text: string
    readonly channelType: string
    readonly matterRef?: string | null
  }[]
}

function matchCustomExperts(
  experts: readonly { readonly expertId: string; readonly name: string; readonly role: string; readonly duty?: string }[],
  query: string,
): readonly SearchExpertHit[] {
  const needle = query.toLowerCase()
  const hits: SearchExpertHit[] = []
  for (const expert of experts) {
    const title = expert.role ? `${expert.name} · ${expert.role}` : expert.name
    const subtitle = expert.duty?.trim() || expert.role || '自建专家'
    if (
      expert.name.toLowerCase().includes(needle)
      || expert.role.toLowerCase().includes(needle)
      || (expert.duty ?? '').toLowerCase().includes(needle)
    ) {
      hits.push({ id: expert.expertId, title, subtitle })
      if (hits.length >= 10) break
    }
  }
  return hits
}

function matchInboxMessages(
  messages: readonly {
    readonly messageId: string
    readonly senderName: string
    readonly text: string
    readonly channelType: string
    readonly matterRef?: string | null
  }[],
  query: string,
): readonly SearchInboxHit[] {
  const needle = query.toLowerCase()
  const hits: SearchInboxHit[] = []
  for (const msg of messages) {
    if (
      msg.senderName.toLowerCase().includes(needle)
      || msg.text.toLowerCase().includes(needle)
      || msg.channelType.toLowerCase().includes(needle)
    ) {
      const compact = msg.text.replace(/\s+/gu, ' ').trim()
      hits.push({
        id: msg.messageId,
        title: `${msg.senderName}：${compact.slice(0, 64)}`,
        subtitle: `${msg.channelType} 收件消息`,
        ...(msg.matterRef ? { matterRef: msg.matterRef } : {}),
      })
      if (hits.length >= 10) break
    }
  }
  return hits
}

/** Matter hits: case-insensitive substring over the titled fields, one hit per matter, capped. */
export function matchMatters(facts: readonly MatterSearchFact[], query: string): readonly SearchMatterHit[] {
  const needle = query.toLowerCase()
  const hits: SearchMatterHit[] = []
  const seen = new Set<string>()
  for (const fact of facts) {
    if (seen.has(fact.matterRef)) continue
    const fields: Array<[SearchMatterHit['matchedField'], string]> = [
      ['goal', fact.goal],
      ['deliverable', fact.deliverable],
      ['responsibility', fact.responsibility],
    ]
    for (const [field, text] of fields) {
      if (text !== '' && text.toLowerCase().includes(needle)) {
        seen.add(fact.matterRef)
        hits.push({ matterRef: fact.matterRef, title: fact.goal === '' ? fact.matterRef : fact.goal, matchedField: field })
        break
      }
    }
  }
  return hits
}

/** The session section as the base's own answer shape; an unrecognised shape is its own failure. */
function sessionsFrom(
  answer: { readonly ok: true, readonly result: unknown } | { readonly ok: false, readonly code: string },
  excludedIds?: ReadonlySet<string>,
): SearchSessionsSection {
  if (!answer.ok) {
    // The missing engine keeps its named state; anything else is a failure with its code.
    return answer.code === 'bridge-search-unavailable'
      ? { state: 'unavailable', code: answer.code }
      : { state: 'failed', code: answer.code }
  }
  const result = answer.result
  if (!isRecord(result) || !Array.isArray(result.items) || typeof result.hasMore !== 'boolean'
    || (result.nextCursor !== undefined && typeof result.nextCursor !== 'string')) {
    return { state: 'failed', code: 'bridge-answer-unrecognised' }
  }
  const items: Array<{ sessionId: string, snippet: string }> = []
  for (const item of result.items) {
    if (!isRecord(item) || typeof item.sessionId !== 'string' || item.sessionId === '' || typeof item.snippet !== 'string') {
      return { state: 'failed', code: 'bridge-answer-unrecognised' }
    }
    if (excludedIds?.has(item.sessionId) === true || item.sessionId.startsWith('side-') || item.sessionId.startsWith('internal-')) {
      continue
    }
    items.push({ sessionId: item.sessionId, snippet: item.snippet })
  }
  return { state: 'available', items, hasMore: result.hasMore, ...(result.nextCursor === undefined ? {} : { nextCursor: result.nextCursor }) }
}

export interface Searcher {
  readonly search: (query: string, cursor?: string) => Promise<SearchOutcome>
}

export function createSearch(deps: SearchDeps): Searcher {
  return {
    async search(query, cursor) {
      const trimmed = query.trim()
      // The base refuses these too; refusing them here keeps main from spending a bridge call.
      if (trimmed === '' || trimmed.length > MAX_QUERY_CHARS || trimmed.includes('\u0000')) {
        return { state: 'refused', code: 'search-query-invalid' }
      }
      let sessions: SearchSessionsSection
      try {
        const excludedIds = deps.excludeSessionIds?.()
        sessions = sessionsFrom(
          asBridgeAnswer(await deps.callBridge('session/search', [cursor === undefined ? { query: trimmed } : { query: trimmed, cursor }])),
          excludedIds,
        )
      } catch (error) {
        const code = isRecord(error) && typeof error.code === 'string' ? error.code : 'bridge-host-not-ready'
        sessions = { state: 'failed', code }
      }
      // Matters never depend on the session side: with the engine missing, local matching still answers.
      const knowledgeHits = deps.recallKnowledge ? deps.recallKnowledge(trimmed, 15) : []
      const expertHits = deps.customExperts ? matchCustomExperts(deps.customExperts(), trimmed) : []
      const inboxHits = deps.inboxMessages ? matchInboxMessages(deps.inboxMessages(), trimmed) : []
      return {
        state: 'read',
        query: trimmed,
        matters: matchMatters(deps.listMatterFacts(), trimmed),
        sessions,
        ...(knowledgeHits.length > 0 ? { knowledgeHits } : {}),
        ...(expertHits.length > 0 ? { expertHits } : {}),
        ...(inboxHits.length > 0 ? { inboxHits } : {}),
      }
    },
  }
}
