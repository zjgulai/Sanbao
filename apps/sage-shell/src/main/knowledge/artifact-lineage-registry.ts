/**
 * Unforgeable Artifact Lineage Registry & 1:1 True-Count Reconciler (`SAGE-W2-04`, `ADR-0667`).
 *
 * - Persists `ArtifactLineageCard` records in `$SAGE_ROOT/knowledge/artifact-lineage.json` (`0600`).
 * - `openVerifiedLineageArtifact` unconditionally calls `verifySignedArtifactReceipt` against
 *   `allowedRoots` + HMAC secretKey — blocking forged rows pointing to `/etc/hosts` or tampered files.
 * - `reconcileKnowledgeAndMatterCounts` cross-checks registered recall/lineage/knowledge documents
 *   against live disk files (`assertInsideRoot` + `sha256Hex`) for 1:1 true document counts.
 */
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { basename, join, relative } from 'node:path'

import { isRecord } from '../../base/record.js'
import { mintId, readEnvelope, writeAtomicBytes0600, writeEnvelope } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import type { RecallIndexSqlite } from '../../persistence/recall-index-sqlite.js'
import { sha256Hex } from '../../profile/digest.js'
import { assertInsideRoot, issueSignedArtifactReceipt, verifySignedArtifactReceipt } from '../security/artifact-receipt.js'
import { assertSafePath } from '../security/path-jail.js'
import { appendKnowledgeEntry, readKnowledgeBases, writeKnowledgeBases, type KnowledgeBaseRecord } from './knowledge-store.js'

export const ARTIFACT_LINEAGE_SCHEMA = 'sage.knowledge.artifact-lineage.v1'
export const AD_AGENT_STAGING_PROPOSAL_TOOL = 'ad_growth__propose_winning_card_to_ad_agent_staging'
export type ArtifactApprovalStatus = 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED'

export interface LineageMcpReceiptRef {
  readonly callId: string
  readonly connectorSlug: string
  readonly toolName: string
  readonly artifactSha256?: string | null
}

export interface ArtifactLineageCard {
  readonly artifactId: string
  readonly matterId: string
  readonly skuCode: string
  readonly market: string
  readonly expertId: string
  readonly title: string
  readonly inputFilesSha256: readonly string[]
  readonly mcpReceipts: readonly LineageMcpReceiptRef[]
  readonly fileSha256: string
  readonly receiptSignature: string
  readonly byteSize: number
  readonly approvalStatus: ArtifactApprovalStatus
  readonly filePath: string
  readonly createdAt: string
}

export interface ReconcileKnowledgeCountsReport {
  readonly trueDocumentCount: number
  readonly survivingDocIds: readonly string[]
  readonly purgedMissingDocIds: readonly string[]
  readonly purgedTamperedDocIds: readonly string[]
  readonly baseCountsByBaseId: Readonly<Record<string, number>>
}

export interface AdAgentStagingMcpProposal {
  readonly toolName: typeof AD_AGENT_STAGING_PROPOSAL_TOOL
  readonly requiresUserApproval: true
  readonly arguments: {
    readonly artifact_id: string
    readonly matter_id: string
    readonly sku_code: string
    readonly market: string
    readonly expert_id: string
    readonly title: string
    readonly file_sha256: string
    readonly input_files_sha256: readonly string[]
    readonly mcp_call_ids: readonly string[]
  }
}

function parseLineageCard(raw: unknown): ArtifactLineageCard | null {
  if (!isRecord(raw)) return null
  const requiredStrings = ['artifactId', 'matterId', 'skuCode', 'market', 'expertId', 'title', 'fileSha256', 'receiptSignature', 'filePath', 'createdAt'] as const
  if (requiredStrings.some((k) => typeof raw[k] !== 'string')) return null
  if (typeof raw.byteSize !== 'number' || !Array.isArray(raw.inputFilesSha256) || !Array.isArray(raw.mcpReceipts)) return null
  if (raw.approvalStatus !== 'PENDING_REVIEW' && raw.approvalStatus !== 'APPROVED' && raw.approvalStatus !== 'REJECTED') return null
  return {
    artifactId: String(raw.artifactId),
    matterId: String(raw.matterId),
    skuCode: String(raw.skuCode),
    market: String(raw.market),
    expertId: String(raw.expertId),
    title: String(raw.title),
    inputFilesSha256: raw.inputFilesSha256.filter((x): x is string => typeof x === 'string'),
    mcpReceipts: raw.mcpReceipts.filter(isRecord).map((r) => ({
      callId: String(r.callId ?? ''),
      connectorSlug: String(r.connectorSlug ?? ''),
      toolName: String(r.toolName ?? ''),
      artifactSha256: typeof r.artifactSha256 === 'string' ? r.artifactSha256 : null,
    })),
    fileSha256: String(raw.fileSha256),
    receiptSignature: String(raw.receiptSignature),
    byteSize: Number(raw.byteSize),
    approvalStatus: raw.approvalStatus,
    filePath: String(raw.filePath),
    createdAt: String(raw.createdAt),
  }
}

export interface ArtifactLineageRegistry {
  registerDeliverable(input: {
    readonly artifactId?: string
    readonly matterId: string
    readonly skuCode: string
    readonly market: string
    readonly expertId: string
    readonly title: string
    readonly filePath: string
    readonly inputFilesSha256?: readonly string[]
    readonly mcpReceipts?: readonly LineageMcpReceiptRef[]
    readonly approvalStatus?: ArtifactApprovalStatus
    readonly baseId?: string | null
    readonly recallStore?: RecallIndexSqlite
    readonly createdAt?: string
  }): ArtifactLineageCard
  setApprovalStatus(artifactId: string, status: ArtifactApprovalStatus): ArtifactLineageCard
  getCard(artifactId: string): ArtifactLineageCard | null
  listCards(matterId?: string): readonly ArtifactLineageCard[]
  openVerifiedLineageArtifact(target: string | ArtifactLineageCard): {
    readonly card: ArtifactLineageCard
    readonly canonicalPath: string
    readonly bytes: Buffer
  }
  reconcileKnowledgeAndMatterCounts(options: {
    readonly recallStore: RecallIndexSqlite
    readonly syncKnowledgeBasesIndex?: boolean
  }): ReconcileKnowledgeCountsReport
  promoteDeliverableToKnowledge(input: {
    readonly artifactId: string
    readonly targetBaseId?: string
    readonly recallStore: RecallIndexSqlite
  }): { readonly promotedCard: ArtifactLineageCard; readonly promotedRelPath: string }
  buildAdAgentStagingProposal(target: string | ArtifactLineageCard): AdAgentStagingMcpProposal
}

export function createArtifactLineageRegistry(options: {
  readonly sageRoot: string
  readonly allowedRoots?: readonly string[]
  readonly secretKey: Buffer | string
}): ArtifactLineageRegistry {
  const allowedRoots = options.allowedRoots ?? [options.sageRoot]
  const lineageFile = assertSafePath(join(options.sageRoot, DATA_FILES.knowledgeArtifactLineage), {
    allowedRoots: [options.sageRoot],
  })

  const loadCards = (): ArtifactLineageCard[] => {
    const read = readEnvelope(lineageFile, ARTIFACT_LINEAGE_SCHEMA, parseLineageCard)
    if (read === 'absent') return []
    if (read === 'invalid') throw new Error('artifact-lineage: corrupted lineage envelope')
    return [...read]
  }

  const saveCards = (cards: readonly ArtifactLineageCard[]): void => {
    if (!writeEnvelope(lineageFile, ARTIFACT_LINEAGE_SCHEMA, cards)) {
      throw new Error('artifact-lineage: failed to persist lineage envelope')
    }
  }

  return {
    registerDeliverable(input) {
      const receipt = issueSignedArtifactReceipt({ filePath: input.filePath, allowedRoots, secretKey: options.secretKey })
      const existing = loadCards()
      const artifactId = input.artifactId ?? mintId('ARTF', new Set(existing.map((c) => c.artifactId)))
      const createdAt = input.createdAt ?? new Date().toISOString()
      const card: ArtifactLineageCard = {
        artifactId,
        matterId: input.matterId,
        skuCode: input.skuCode,
        market: input.market,
        expertId: input.expertId,
        title: input.title,
        inputFilesSha256: [...(input.inputFilesSha256 ?? [])],
        mcpReceipts: [...(input.mcpReceipts ?? [])],
        fileSha256: receipt.sha256,
        receiptSignature: receipt.signature,
        byteSize: receipt.byteLength,
        approvalStatus: input.approvalStatus ?? 'PENDING_REVIEW',
        filePath: receipt.canonicalPath,
        createdAt,
      }
      saveCards([...existing.filter((c) => c.artifactId !== artifactId), card])

      if (input.recallStore !== undefined) {
        const rel = relative(options.sageRoot, receipt.canonicalPath).split('\\').join('/')
        const relPath = rel.startsWith('..') ? receipt.canonicalPath : rel
        const bodyText = receipt.byteLength <= 2 * 1024 * 1024 ? readFileSync(receipt.canonicalPath, 'utf8') : card.title
        input.recallStore.upsertDocument({
          docId: `art:${card.artifactId}`,
          baseId: input.baseId ?? null,
          matterId: card.matterId,
          skuCode: card.skuCode,
          market: card.market,
          expertId: card.expertId,
          title: card.title,
          relPath,
          fileSha256: card.fileSha256,
          byteSize: card.byteSize,
          bodyText,
          indexedAt: createdAt,
        })
      }
      return card
    },

    setApprovalStatus(artifactId, status) {
      const existing = loadCards()
      const idx = existing.findIndex((c) => c.artifactId === artifactId)
      if (idx === -1) throw new Error(`artifact-lineage: unknown artifactId ${artifactId}`)
      const updated: ArtifactLineageCard = { ...existing[idx]!, approvalStatus: status }
      existing[idx] = updated
      saveCards(existing)
      return updated
    },

    getCard: (artifactId) => loadCards().find((c) => c.artifactId === artifactId) ?? null,
    listCards: (matterId) => {
      const cards = loadCards()
      return matterId === undefined ? cards : cards.filter((c) => c.matterId === matterId)
    },

    openVerifiedLineageArtifact(target) {
      const card = typeof target === 'string' ? this.getCard(target) : target
      if (card === null) throw new Error(`artifact-lineage: artifact not found: ${String(target)}`)
      const verified = verifySignedArtifactReceipt({
        filePath: card.filePath,
        expectedSha256: card.fileSha256,
        signature: card.receiptSignature,
        secretKey: options.secretKey,
        allowedRoots,
      })
      return { card, canonicalPath: verified.canonicalPath, bytes: readFileSync(verified.canonicalPath) }
    },

    reconcileKnowledgeAndMatterCounts({ recallStore, syncKnowledgeBasesIndex = true }) {
      const survivingDocIds: string[] = []
      const purgedMissingDocIds: string[] = []
      const purgedTamperedDocIds: string[] = []
      const baseCountsByBaseId: Record<string, number> = {}

      for (const doc of recallStore.listDocuments()) {
        const candidateAbs = doc.relPath.startsWith('/') ? doc.relPath : join(options.sageRoot, doc.relPath)
        let canonicalAbs: string | null = null
        for (const root of allowedRoots) {
          try {
            canonicalAbs = assertInsideRoot(root, candidateAbs)
            break
          } catch {
            // try the next authorized workspace root
          }
        }
        if (canonicalAbs === null) {
          recallStore.removeDocument(doc.docId); purgedTamperedDocIds.push(doc.docId); continue
        }
        if (!existsSync(canonicalAbs)) {
          recallStore.removeDocument(doc.docId); purgedMissingDocIds.push(doc.docId); continue
        }
        const st = lstatSync(canonicalAbs)
        if (st.isSymbolicLink() || !st.isFile() || sha256Hex(readFileSync(canonicalAbs)) !== doc.fileSha256.toLowerCase()) {
          recallStore.removeDocument(doc.docId); purgedTamperedDocIds.push(doc.docId); continue
        }
        survivingDocIds.push(doc.docId)
        if (doc.baseId !== null) baseCountsByBaseId[doc.baseId] = (baseCountsByBaseId[doc.baseId] ?? 0) + 1
      }

      const cards = loadCards()
      const validCards = cards.filter((card) => {
        try {
          verifySignedArtifactReceipt({
            filePath: card.filePath, expectedSha256: card.fileSha256,
            signature: card.receiptSignature, secretKey: options.secretKey, allowedRoots,
          })
          return true
        } catch { return false }
      })
      if (validCards.length !== cards.length) saveCards(validCards)

      if (syncKnowledgeBasesIndex) {
        const kbRead = readKnowledgeBases(options.sageRoot)
        if (kbRead.state === 'read' && kbRead.bases.length > 0) {
          const nowIso = new Date().toISOString()
          const nextRecords: KnowledgeBaseRecord[] = kbRead.bases.map((b) => ({
            baseId: b.baseId,
            name: b.name,
            ...(b.kind === undefined ? {} : { kind: b.kind }),
            scope: b.scope,
            workspaceRefs: b.workspaceRefs,
            documentCount: b.kind === 'mcp' ? b.documentCount : (baseCountsByBaseId[b.baseId] ?? 0),
            updatedAt: nowIso,
            ...(b.citationEnabled === undefined ? {} : { citationEnabled: b.citationEnabled }),
            ...(b.mcpBinding === undefined ? {} : { mcpBinding: b.mcpBinding }),
          }))
          writeKnowledgeBases(options.sageRoot, nextRecords)
        }
      }

      return { trueDocumentCount: survivingDocIds.length, survivingDocIds, purgedMissingDocIds, purgedTamperedDocIds, baseCountsByBaseId }
    },

    promoteDeliverableToKnowledge(input) {
      const { card, bytes } = this.openVerifiedLineageArtifact(input.artifactId)
      const safeFile = `${card.artifactId}-${basename(card.filePath).replace(/[^A-Za-z0-9._-]/gu, '_')}`
      const promotedAbs = assertSafePath(join(options.sageRoot, 'knowledge', 'promoted', safeFile), { allowedRoots: [options.sageRoot] })
      if (!writeAtomicBytes0600(promotedAbs, bytes).ok) throw new Error('artifact-lineage: failed to write promoted knowledge file')
      if (input.targetBaseId !== undefined && bytes.byteLength <= 512 * 1024) {
        appendKnowledgeEntry(options.sageRoot, {
          baseId: input.targetBaseId, title: card.title, content: bytes.toString('utf8'),
          sourceRef: `lineage:${card.artifactId}:${card.fileSha256.slice(0, 12)}`,
        })
      }
      const promotedCard = this.registerDeliverable({
        artifactId: `${card.artifactId}-KB`, matterId: card.matterId, skuCode: card.skuCode,
        market: card.market, expertId: card.expertId, title: card.title, filePath: promotedAbs,
        inputFilesSha256: card.inputFilesSha256, mcpReceipts: card.mcpReceipts,
        approvalStatus: 'APPROVED', baseId: input.targetBaseId ?? null, recallStore: input.recallStore,
      })
      return { promotedCard, promotedRelPath: relative(options.sageRoot, promotedAbs).split('\\').join('/') }
    },

    buildAdAgentStagingProposal(target) {
      const { card } = this.openVerifiedLineageArtifact(target)
      if (card.approvalStatus !== 'APPROVED') {
        throw new Error(`ERR_LINEAGE_APPROVAL_REQUIRED: artifact ${card.artifactId} is ${card.approvalStatus}`)
      }
      return {
        toolName: AD_AGENT_STAGING_PROPOSAL_TOOL,
        requiresUserApproval: true,
        arguments: {
          artifact_id: card.artifactId, matter_id: card.matterId, sku_code: card.skuCode,
          market: card.market, expert_id: card.expertId, title: card.title,
          file_sha256: card.fileSha256, input_files_sha256: [...card.inputFilesSha256],
          mcp_call_ids: card.mcpReceipts.map((r) => r.callId),
        },
      }
    },
  }
}
