/**
 * Ledger-Pinned Lossless Context Compactor (`SAGE-W2-02`, `ADR-0667`).
 *
 * Emits a dual-segment compacted context on `/compact`:
 *   1) `<narrative_process_summary>` bounded strictly to `<= 500` chars;
 *   2) `<ledger_pinned_anchor>` reading canonical JSON directly from `ledger-v1.sqlite3`
 *      (`verified_business_facts` + `pending_rollback_actions`), overriding any LLM narrative
 *      hallucination so 3, 5, or 100 consecutive `/compact` passes preserve every numeric metric
 *      (`TCPL = 41.83`, `VAT = 19`, `DOS = 14.5`, `AOV`, `COGS`, `G2_DIFF_RATE`, etc.) with 0% drift.
 */
import { isRecord } from '../../base/record.js'
import { safeJsonParse } from '../../base/safe-json.js'
import type {
  LedgerSqliteStore,
  PendingRollbackActionRecord,
} from '../../persistence/ledger-sqlite-store.js'
import { classifyFactFreshness, type L1FactFreshness } from '../memory/tiered-memory-vault.js'

export const MAX_NARRATIVE_SUMMARY_CHARS = 500
export const LEDGER_PINNED_ANCHOR_SCHEMA = 'sage.ledger-pinned-anchor.v1'

const ANCHOR_BLOCK_RE = /<ledger_pinned_anchor>\s*([\s\S]*?)\s*<\/ledger_pinned_anchor>/gu
const NARRATIVE_BLOCK_RE = /<narrative_process_summary>\s*([\s\S]*?)\s*<\/narrative_process_summary>/gu

export interface CompactionTurnMessage {
  readonly role: 'user' | 'assistant' | 'system'
  readonly content: string
}

export interface PinnedVerifiedFactEntry {
  readonly factId: string
  readonly skuCode: string
  readonly market: string
  readonly metricKey: string
  readonly metricValueNum: number
  readonly unit: string
  readonly validUntil: string | null
  readonly freshness: L1FactFreshness
  readonly sourceSha256: string
}

export interface PinnedRollbackEntry {
  readonly adId: string
  readonly actionSummary: string
  readonly status: string
  readonly baselineMetrics: Readonly<Record<string, unknown>>
}

export interface LedgerPinnedAnchorPayload {
  readonly schema: typeof LEDGER_PINNED_ANCHOR_SCHEMA
  readonly matterId: string
  readonly activeFactsByKey: Readonly<Record<string, number>>
  readonly verifiedFacts: readonly PinnedVerifiedFactEntry[]
  readonly pendingRollbackAdIds: readonly string[]
  readonly pendingRollbackActions: readonly PinnedRollbackEntry[]
}

export interface LedgerPinnedCompactionResult {
  readonly narrativeSummary: string
  readonly anchor: LedgerPinnedAnchorPayload
  readonly compactedContext: string
}

function stripPreviousCompactionBlocks(raw: string): string {
  return raw
    .replace(ANCHOR_BLOCK_RE, '')
    .replace(NARRATIVE_BLOCK_RE, '$1')
    .replace(/\s+/gu, ' ')
    .trim()
}

function clampNarrative(raw: string): string {
  const cleaned = stripPreviousCompactionBlocks(raw)
  return cleaned.length <= MAX_NARRATIVE_SUMMARY_CHARS
    ? cleaned
    : `${cleaned.slice(0, MAX_NARRATIVE_SUMMARY_CHARS - 1)}…`
}

function defaultNarrativeSummarizer(messages: readonly CompactionTurnMessage[]): string {
  const parts: string[] = []
  for (const msg of messages) {
    const clean = stripPreviousCompactionBlocks(msg.content)
    if (clean !== '') parts.push(`[${msg.role}] ${clean}`)
  }
  return parts.join(' | ')
}

export async function compactWithLedgerAnchor(input: {
  readonly matterId: string
  readonly messages: readonly CompactionTurnMessage[]
  readonly ledgerStore: LedgerSqliteStore
  readonly summarizeNarrative?: (messages: readonly CompactionTurnMessage[]) => string | Promise<string>
  readonly skuCode?: string
  readonly market?: string
  readonly nowMs?: number
}): Promise<LedgerPinnedCompactionResult> {
  const evalNow = input.nowMs ?? Date.now()
  const sanitizedMessages: CompactionTurnMessage[] = input.messages.map((m) => ({
    role: m.role,
    content: stripPreviousCompactionBlocks(m.content),
  }))

  const summarizer = input.summarizeNarrative ?? defaultNarrativeSummarizer
  const rawNarrative = await summarizer(sanitizedMessages)
  const narrativeSummary = clampNarrative(String(rawNarrative ?? ''))

  const rawFacts = input.ledgerStore.listVerifiedBusinessFacts({
    matterId: input.matterId,
    ...(input.skuCode === undefined ? {} : { skuCode: input.skuCode }),
    ...(input.market === undefined ? {} : { market: input.market }),
  })

  const activeFactsByKey: Record<string, number> = {}
  const verifiedFacts: PinnedVerifiedFactEntry[] = rawFacts.map((f) => {
    const freshness = classifyFactFreshness(f.validUntil, evalNow)
    if (freshness === 'ACTIVE') {
      activeFactsByKey[f.metricKey] = f.metricValueNum
    }
    return {
      factId: f.factId,
      skuCode: f.skuCode,
      market: f.market,
      metricKey: f.metricKey,
      metricValueNum: f.metricValueNum,
      unit: f.unit,
      validUntil: f.validUntil,
      freshness,
      sourceSha256: f.sourceSha256,
    }
  })

  const rawRollbacks: readonly PendingRollbackActionRecord[] = input.ledgerStore.listPendingRollbackActions(
    input.matterId,
    'PENDING',
  )
  const pendingRollbackActions: PinnedRollbackEntry[] = rawRollbacks.map((r) => ({
    adId: r.adId,
    actionSummary: r.actionSummary,
    status: r.status,
    baselineMetrics: r.baselineMetrics,
  }))
  const pendingRollbackAdIds = pendingRollbackActions.map((r) => r.adId)

  const anchor: LedgerPinnedAnchorPayload = {
    schema: LEDGER_PINNED_ANCHOR_SCHEMA,
    matterId: input.matterId,
    activeFactsByKey,
    verifiedFacts,
    pendingRollbackAdIds,
    pendingRollbackActions,
  }

  const compactedContext = [
    '<narrative_process_summary>',
    narrativeSummary,
    '</narrative_process_summary>',
    '<ledger_pinned_anchor>',
    JSON.stringify(anchor),
    '</ledger_pinned_anchor>',
  ].join('\n')

  return {
    narrativeSummary,
    anchor,
    compactedContext,
  }
}

export function extractLedgerPinnedAnchor(compactedContext: string): LedgerPinnedAnchorPayload | null {
  ANCHOR_BLOCK_RE.lastIndex = 0
  let lastJson: string | null = null
  for (const match of compactedContext.matchAll(ANCHOR_BLOCK_RE)) {
    lastJson = match[1] ?? null
  }
  if (lastJson === null) return null
  const parsed = safeJsonParse<LedgerPinnedAnchorPayload>(lastJson)
  if (!parsed.ok || !isRecord(parsed.value) || parsed.value.schema !== LEDGER_PINNED_ANCHOR_SCHEMA) {
    return null
  }
  return parsed.value
}
