/** R5 / R8 main-side construction, kept out of `index.ts` so the entry file stays under its
 *  1680-line contract: one acceptance ledger and one knowledge-detail read, both device-local.
 *
 *  Both are pure wiring over main-owned stores. `index.ts` spreads the returned objects into the
 *  provider assembly; nothing here reads Electron or the window. */
import { randomBytes, randomUUID } from 'node:crypto'
import { join } from 'node:path'

import type { AcceptanceDecisionRequest } from '../../appservice/contracts.js'
import type { SagePaths } from '../../profile/paths.js'
import type { RecordOutcomeReviewInput } from '../../domain/business-matter.js'
import type { AcceptanceLifecyclePort, AcceptanceReceiptContext } from './acceptance-store.js'
import { readAgentPresetMetrics, readRouteMetrics } from '../observability/run-telemetry.js'
import { readRoutingPolicy } from '../settings/model-routing.js'

import { createAcceptanceStore } from './acceptance-store.js'
import { readKnowledgeBases, readKnowledgeEntries } from '../knowledge/knowledge-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'

export function createAcceptanceWiring(paths: SagePaths, lifecycle?: AcceptanceLifecyclePort) {
  const acceptance = createAcceptanceStore({
    file: join(paths.root, DATA_FILES.acceptanceDecisions),
    now: () => new Date().toISOString(),
    nextId: () => randomUUID(),
    randomKey: () => randomBytes(32),
    lifecycle,
  })
  return {
    acceptance: () => acceptance.snapshot(),
    acceptanceDecide: (request: AcceptanceDecisionRequest, context?: AcceptanceReceiptContext) => acceptance.decide(request, context),
    acceptanceRecordReceipt: (decisionId: string, context: AcceptanceReceiptContext) => acceptance.acceptanceRecordReceipt(decisionId, context),
    recordOutcomeReview: (matterRef: string, revisionId: string, input: RecordOutcomeReviewInput) => acceptance.recordOutcomeReview(matterRef, revisionId, input),
    pendingCandidateCount: (matterRef: string, rawCount: number) => {
      if (rawCount <= 0) return 0
      const snap = acceptance.snapshot()
      if (snap.state !== 'read') return rawCount
      if (snap.locks.some((lock) => lock.matterRef === matterRef)) return 0
      const latest = snap.decisions.filter((decision) => decision.matterRef === matterRef).at(-1)
      return latest?.outcome === 'accepted' ? 0 : rawCount
    },
  }
}

/** R8: the detail half of the knowledge family. The list half stays on the state readout; this
 *  port answers one named base, and a base that is not in the index is its own reason. */
export function createKnowledgeReadWiring(paths: SagePaths) {
  return {
    // A17 / NA-01: an unreadable ledger answers null on the status, never an empty table.
    routeMetricsRead: () => { const read = readRouteMetrics(paths.root); return read.state === 'read' ? read.report : null },
    agentPresetMetricsRead: () => { const read = readAgentPresetMetrics(paths.root); return read.state === 'read' ? read.report : null },
    routingRead: () => readRoutingPolicy(paths.root),
    knowledgeRead: (request: { readonly baseId: string }) => {
      const bases = readKnowledgeBases(paths.root)
      if (bases.state !== 'read') return { state: 'unavailable' as const, reason: 'knowledge-store-unavailable' as const }
      const base = bases.bases.find((entry) => entry.baseId === request.baseId)
      if (base === undefined) return { state: 'unavailable' as const, reason: 'knowledge-base-not-found' as const }
      const entries = readKnowledgeEntries(paths.root, request.baseId)
      if (entries === null) return { state: 'unavailable' as const, reason: 'knowledge-store-unavailable' as const }
      return {
        state: 'read' as const,
        base,
        entries: entries.map((entry) => ({
          entryId: entry.entryId,
          baseId: entry.baseId,
          title: entry.title,
          content: entry.content,
          createdAt: entry.createdAt,
          sourceRef: entry.sourceRef ?? null,
          citationEnabled: entry.citationEnabled !== false,
          citationCount: entry.citationCount ?? 0,
        })),
      }
    },
  }
}
