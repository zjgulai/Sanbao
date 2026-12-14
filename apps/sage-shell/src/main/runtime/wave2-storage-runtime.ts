/**
 * Wave 2 production storage & artifact runtime (`SAGE-W2-01/02/03/04`, `ADR-0667`).
 *
 * Owns the startup lifecycle of the ledger and recall SQLite stores, wires the
 * ledger-pinned `/compact` path, scenario fork projection on session forks, artifact
 * lineage/thumbnail registration on observed deliverables, and count reconciliation.
 */
import { existsSync, realpathSync } from 'node:fs'
import { join } from 'node:path'

import { openLedgerSqliteStore, type LedgerSqliteStore } from '../../persistence/ledger-sqlite-store.js'
import { openRecallIndexSqlite, type RecallIndexSqlite } from '../../persistence/recall-index-sqlite.js'
import { sha256Hex } from '../../profile/digest.js'
import {
  createArtifactLineageRegistry,
  type ArtifactLineageCard,
  type ArtifactLineageRegistry,
  type ReconcileKnowledgeCountsReport,
} from '../knowledge/artifact-lineage-registry.js'
import { createOffscreenThumbnailWorker } from '../knowledge/offscreen-thumbnail-worker.js'
import {
  compactWithLedgerAnchor,
  type CompactionTurnMessage,
  type LedgerPinnedAnchorPayload,
} from '../session/ledger-pinned-compactor.js'
import { createScenarioForkTree, type ScenarioTurnNode } from '../session/scenario-fork-projector.js'

export interface ObservedArtifactInput {
  readonly artifactId: string
  readonly path: string
  readonly name: string
  readonly state: 'ready' | 'absent' | 'unconfirmed'
  readonly bytes?: number | null
  readonly baseId?: string | null
}

export interface Wave2StorageRuntimeOptions {
  readonly sageRoot: string
  readonly now?: () => string
  readonly nowMs?: () => number
  readonly allowedWorkspaceRoots?: readonly string[]
}

export interface CompactCommandInput {
  readonly matterRef: string
  readonly sessionId: string
  readonly requestId: string
  readonly transcript: readonly { readonly role: 'user' | 'assistant'; readonly text: string }[]
}

export type CompactCommandResult =
  | { readonly ok: true; readonly commandId: string; readonly anchor: LedgerPinnedAnchorPayload; readonly compactedContext: string }
  | { readonly ok: false; readonly code: string }

export interface SessionForkProjection {
  readonly matterRef: string
  readonly parentSessionId: string
  readonly childSessionId: string
  readonly lineageMessageIds: readonly string[]
}

export interface Wave2StorageRuntime {
  readonly ledger: LedgerSqliteStore
  readonly recall: RecallIndexSqlite
  readonly lineage: ArtifactLineageRegistry
  compactSession(input: CompactCommandInput): Promise<CompactCommandResult>
  recordSessionFork(input: { readonly matterRef: string; readonly parentSessionId: string; readonly childSessionId: string; readonly createdAt?: string }): SessionForkProjection
  getSessionForkLineage(sessionId: string): readonly ScenarioTurnNode[]
  observeArtifacts(input: {
    readonly matterRef: string
    readonly workspaceRoot: string
    readonly records: readonly ObservedArtifactInput[]
  }): Promise<{ readonly registeredCardIds: readonly string[]; readonly thumbnailPaths: readonly string[] }>
  reconcileCounts(): ReconcileKnowledgeCountsReport
  close(): void
}

function runtimeSecretKey(sageRoot: string): string {
  const canonical = (() => {
    try { return realpathSync.native(sageRoot) } catch { return sageRoot }
  })()
  return sha256Hex(`sage.wave2.runtime.v1:${canonical}`)
}

export function createWave2StorageRuntime(options: Wave2StorageRuntimeOptions): Wave2StorageRuntime {
  const now = options.now ?? (() => new Date().toISOString())
  const nowMs = options.nowMs ?? (() => Date.now())
  const ledger = openLedgerSqliteStore({ sageRoot: options.sageRoot })
  let recall: RecallIndexSqlite
  try {
    recall = openRecallIndexSqlite({ sageRoot: options.sageRoot })
    const haystack = [join(options.sageRoot, 'knowledge'), join(options.sageRoot, 'matters')]
    if (recall.countDocuments() === 0 && haystack.some((dir) => existsSync(dir))) {
      recall.rebuildFromDisk()
    }
  } catch (error) {
    ledger.close()
    throw error
  }
  const allowedRoots: string[] = [...new Set([options.sageRoot, ...(options.allowedWorkspaceRoots ?? [])])]
  const secretKey = runtimeSecretKey(options.sageRoot)
  const lineage = createArtifactLineageRegistry({ sageRoot: options.sageRoot, allowedRoots, secretKey })
  const forkTrees = new Map<string, ReturnType<typeof createScenarioForkTree>>()
  const seenForkNodes = new Set<string>()
  const thumbnailWorkers = new Map<string, ReturnType<typeof createOffscreenThumbnailWorker>>()
  let closed = false

  const treeFor = (matterRef: string): ReturnType<typeof createScenarioForkTree> => {
    let tree = forkTrees.get(matterRef)
    if (tree === undefined) {
      tree = createScenarioForkTree()
      forkTrees.set(matterRef, tree)
    }
    return tree
  }

  const ensureRootNode = (tree: ReturnType<typeof createScenarioForkTree>, sessionId: string, createdAt: string): string => {
    const messageId = `session:${sessionId}`
    if (!seenForkNodes.has(messageId)) {
      tree.appendMessage({
        messageId,
        parentMessageId: null,
        branchId: 'main',
        role: 'system',
        content: `session:${sessionId}`,
        createdAt,
      })
      seenForkNodes.add(messageId)
    }
    return messageId
  }

  const thumbnailWorkerFor = (workspaceRoot: string): ReturnType<typeof createOffscreenThumbnailWorker> => {
    let worker = thumbnailWorkers.get(workspaceRoot)
    if (worker === undefined) {
      worker = createOffscreenThumbnailWorker({ sageRoot: options.sageRoot, allowedSourceRoots: [options.sageRoot, workspaceRoot] })
      thumbnailWorkers.set(workspaceRoot, worker)
    }
    return worker
  }

  return {
    ledger,
    recall,
    lineage,

    async compactSession(input) {
      try {
        const messages: CompactionTurnMessage[] = input.transcript.length > 0
          ? input.transcript.slice(-64).map((entry) => ({
            role: entry.role,
            content: entry.text,
          }))
          : [{ role: 'user', content: 'session compact' }]
        const result = await compactWithLedgerAnchor({
          matterId: input.matterRef,
          messages,
          ledgerStore: ledger,
          nowMs: nowMs(),
        })
        const commandId = `compact-${input.requestId}`
        ledger.recordAuditCheckpoint({
          eventId: commandId,
          matterId: input.matterRef,
          checkpoint: 'TERMINAL',
          actor: 'local-user',
          toolOrAction: 'session/compact',
          eventData: {
            requestId: input.requestId,
            sessionId: input.sessionId,
            anchorSchema: result.anchor.schema,
            activeFactsByKey: result.anchor.activeFactsByKey,
            pendingRollbackAdIds: result.anchor.pendingRollbackAdIds,
            compactedContext: result.compactedContext.slice(0, 12_000),
          },
          recordedAt: now(),
        })
        return { ok: true, commandId, anchor: result.anchor, compactedContext: result.compactedContext }
      } catch (error) {
        const code = error instanceof Error && error.name === 'LedgerSqliteError'
          ? (error as { readonly code?: string }).code ?? 'compact-failed'
          : 'compact-failed'
        return { ok: false, code }
      }
    },

    recordSessionFork(input) {
      const tree = treeFor(input.matterRef)
      const createdAt = input.createdAt ?? now()
      const parentNodeId = ensureRootNode(tree, input.parentSessionId, createdAt)
      const childNodeId = `session:${input.childSessionId}`
      if (!seenForkNodes.has(childNodeId)) {
        tree.appendMessage({
          messageId: childNodeId,
          parentMessageId: parentNodeId,
          branchId: `fork:${input.childSessionId}`,
          role: 'system',
          content: `[session fork] ${input.parentSessionId} -> ${input.childSessionId}`,
          createdAt,
        })
        seenForkNodes.add(childNodeId)
      }
      const lineageMessages = tree.getLineageFromLeaf(childNodeId)
      return {
        matterRef: input.matterRef,
        parentSessionId: input.parentSessionId,
        childSessionId: input.childSessionId,
        lineageMessageIds: lineageMessages.map((node) => node.messageId),
      }
    },

    getSessionForkLineage(sessionId) {
      const messageId = `session:${sessionId}`
      for (const tree of forkTrees.values()) {
        if (!seenForkNodes.has(messageId)) continue
        return tree.getLineageFromLeaf(messageId)
      }
      return []
    },

    async observeArtifacts(input) {
      if (!allowedRoots.includes(input.workspaceRoot)) allowedRoots.push(input.workspaceRoot)
      const registeredCardIds: string[] = []
      const thumbnailPaths: string[] = []
      const worker = thumbnailWorkerFor(input.workspaceRoot)
      for (const record of input.records) {
        if (record.state !== 'ready' || record.path === '') continue
        let card: ArtifactLineageCard
        try {
          card = lineage.registerDeliverable({
            artifactId: record.artifactId,
            matterId: input.matterRef,
            skuCode: '',
            market: '',
            expertId: '',
            title: record.name,
            filePath: record.path,
            baseId: record.baseId ?? null,
            recallStore: recall,
            createdAt: now(),
          })
          registeredCardIds.push(card.artifactId)
        } catch {
          continue
        }
        try {
          const thumbnail = await worker.generateThumbnail({
            sourceFilePath: record.path,
            title: record.name,
            docId: `art:${card.artifactId}`,
            recallStore: recall,
          })
          thumbnailPaths.push(thumbnail.thumbnailRelPath)
        } catch {
          // Thumbnail generation is a derived artifact; lineage and artifact cards stay valid.
        }
      }
      try {
        lineage.reconcileKnowledgeAndMatterCounts({ recallStore: recall })
      } catch {
        // Count reconciliation is best-effort during observation; reads re-sync on demand.
      }
      return { registeredCardIds, thumbnailPaths }
    },

    reconcileCounts() {
      return lineage.reconcileKnowledgeAndMatterCounts({ recallStore: recall })
    },

    close() {
      if (closed) return
      closed = true
      try { recall.close() } catch { /* best-effort */ }
      try { ledger.close() } catch { /* best-effort */ }
    },
  }
}
