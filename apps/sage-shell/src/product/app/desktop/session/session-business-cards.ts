/**
 * T-W6-01: the structured business cards projected from a tool result.
 *
 * The main process already admitted the payload through the `domain/evo-contracts` negative-control
 * guards; the renderer re-parses at its own boundary (`session-tool-results.ts`). This module only
 * maps an admitted `businessCard` slot to its conversation node — it never repairs a payload and
 * never invents a card from a missing one. Kept out of `session-assembly.ts` so that file stays
 * inside its 800-line budget.
 */
import type { DesktopToolResult } from './session.js'
import type { ConversationNode } from './session-assembly.js'

export function businessCardNodesOf(result: DesktopToolResult, turn: number | null): readonly ConversationNode[] {
  if (result.state !== 'read' || result.businessCard === undefined) return []
  const card = result.businessCard
  if (card.kind === 'commerce-diagnostics') {
    return [{
      kind: 'commerce-diagnostics',
      key: `commerce-diagnostics:tool:${result.resultId}`,
      turn,
      diagnostics: card.diagnostics,
    }]
  }
  if (card.kind === 'market-insights') {
    return card.items.length === 0
      ? []
      : [{
          kind: 'market-insights',
          key: `market-insights:tool:${result.resultId}`,
          turn,
          items: card.items,
        }]
  }
  if (card.kind === 'content-review') {
    return [{
      kind: 'content-review',
      key: `content-review:tool:${result.resultId}:${card.report.baselinePackageRevisionId}`,
      turn,
      report: card.report,
    }]
  }
  if (card.kind === 'deterministic-calculator') {
    return [{
      kind: 'deterministic-calculator',
      key: `deterministic-calculator:tool:${result.resultId}`,
      turn,
      card: card.card,
    }]
  }
  if (card.kind === 'store-sentiment') {
    return [{
      kind: 'store-sentiment',
      key: `store-sentiment:tool:${result.resultId}`,
      turn,
      card: card.card,
    }]
  }
  if (card.kind === 'deliverable-view') {
    return [{
      kind: 'deliverable-view',
      key: `deliverable-view:tool:${result.resultId}`,
      turn,
      view: card.view,
    }]
  }
  // The knowledge-coverage summary renders as the flat process section
  // (`KnowledgeCoverageSection`), not as a conversation card; `session-view` reads the same slot.
  return []
}
