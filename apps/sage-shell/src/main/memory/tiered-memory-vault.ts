/**
 * 3-Tier Enterprise Memory Pyramid (`SAGE-W2-02`, `ADR-0667`).
 *
 * - `L0 Constitutional Rules`: frozen read-only registry (VAT formulas, break-even ROAS identity,
 *   platform compliance redlines). Any write/update/delete throws `ERR_CONSTITUTIONAL_MEMORY_READONLY`.
 * - `L1 Verified Business Facts`: reads/records verified numeric facts in `LedgerSqliteStore`,
 *   tagging `validUntil <= nowMs` as `'EXPIRED_REQUOTE_NEEDED'` vs `'ACTIVE'`.
 * - `L2 Collaboration Drafts`: session distillation writes pending diff cards (`memory/l2-drafts.json`);
 *   only explicit user approval promotes an item into `RecallIndexSqlite`.
 */
import { join } from 'node:path'

import { isRecord } from '../../base/record.js'
import { mintId, readEnvelope, writeEnvelope } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import type {
  LedgerSqliteStore,
  VerifiedBusinessFactInput,
  VerifiedBusinessFactRecord,
} from '../../persistence/ledger-sqlite-store.js'
import type { RecallIndexSqlite } from '../../persistence/recall-index-sqlite.js'

export const L2_DRAFTS_SCHEMA = 'sage.memory.l2-drafts.v1'

export interface ConstitutionalRule {
  readonly ruleId: string
  readonly domain: 'tax' | 'finance' | 'compliance' | 'inventory'
  readonly title: string
  readonly formulaOrInvariant: string
}

export const CONSTITUTIONAL_L0_RULES: Readonly<Record<string, ConstitutionalRule>> = Object.freeze({
  'L0-VAT-EU-DE': Object.freeze({
    ruleId: 'L0-VAT-EU-DE',
    domain: 'tax',
    title: '德国站含税售价增值税剥离公式',
    formulaOrInvariant: 'netExVatPrice = grossPrice / (1 + 0.19)',
  }),
  'L0-VAT-UK-STD': Object.freeze({
    ruleId: 'L0-VAT-UK-STD',
    domain: 'tax',
    title: '英国站标准增值税剥离公式',
    formulaOrInvariant: 'netExVatPrice = grossPrice / (1 + 0.20)',
  }),
  'L0-ROAS-BREAKEVEN': Object.freeze({
    ruleId: 'L0-ROAS-BREAKEVEN',
    domain: 'finance',
    title: '保本 ROAS 恒等式',
    formulaOrInvariant: 'breakEvenRoas = 1 / contributionMarginRatio',
  }),
  'L0-COMPLIANCE-MEDICAL-CLAIMS': Object.freeze({
    ruleId: 'L0-COMPLIANCE-MEDICAL-CLAIMS',
    domain: 'compliance',
    title: '跨境医疗器械与母婴宣传合规红线',
    formulaOrInvariant: 'forbid_unverified_clinical_cure_claims == true',
  }),
  'L0-INVENTORY-SCALE-GUARD': Object.freeze({
    ruleId: 'L0-INVENTORY-SCALE-GUARD',
    domain: 'inventory',
    title: '低库存禁扩量硬红线',
    formulaOrInvariant: 'allowBudgetScaleUp => inventoryCoveragePct >= 90 && dosDays >= minSafeDosDays',
  }),
})

export class ConstitutionalMemoryError extends Error {
  readonly code = 'ERR_CONSTITUTIONAL_MEMORY_READONLY' as const

  constructor(operation: string, targetId?: string) {
    super(
      `ERR_CONSTITUTIONAL_MEMORY_READONLY: L0 constitutional memory refuses ${operation}${targetId ? ` (${targetId})` : ''}`,
    )
    this.name = 'ConstitutionalMemoryError'
  }
}

export type L1FactFreshness = 'ACTIVE' | 'EXPIRED_REQUOTE_NEEDED'

export interface L1VerifiedFactView extends VerifiedBusinessFactRecord {
  readonly freshness: L1FactFreshness
}

export interface L2KnowledgeDraftCard {
  readonly draftId: string
  readonly matterId: string
  readonly skuCode: string | null
  readonly market: string | null
  readonly expertId: string | null
  readonly title: string
  readonly proposedContent: string
  readonly diffSummary: string
  readonly evidenceHandle: string
  readonly sourceSha256: string
  readonly relPath: string
  readonly status: 'PENDING' | 'APPROVED' | 'REJECTED'
  readonly createdAt: string
  readonly decidedAt: string | null
  readonly decidedBy: string | null
}

export interface ProposeL2DraftInput {
  readonly matterId: string
  readonly skuCode?: string | null
  readonly market?: string | null
  readonly expertId?: string | null
  readonly title: string
  readonly proposedContent: string
  readonly diffSummary: string
  readonly evidenceHandle: string
  readonly sourceSha256: string
  readonly relPath?: string
  readonly nowIso?: string
}

const DISALLOWED_AUTOMATED_APPROVERS = new Set(['agent', 'distiller', 'system', 'auto', 'background'])

function parseDraftCard(raw: unknown): L2KnowledgeDraftCard | null {
  if (!isRecord(raw)) return null
  if (
    typeof raw.draftId !== 'string'
    || typeof raw.matterId !== 'string'
    || typeof raw.title !== 'string'
    || typeof raw.proposedContent !== 'string'
    || typeof raw.diffSummary !== 'string'
    || typeof raw.evidenceHandle !== 'string'
    || typeof raw.sourceSha256 !== 'string'
    || typeof raw.relPath !== 'string'
    || typeof raw.createdAt !== 'string'
  ) {
    return null
  }
  if (raw.status !== 'PENDING' && raw.status !== 'APPROVED' && raw.status !== 'REJECTED') return null
  return {
    draftId: raw.draftId,
    matterId: raw.matterId,
    skuCode: typeof raw.skuCode === 'string' ? raw.skuCode : null,
    market: typeof raw.market === 'string' ? raw.market : null,
    expertId: typeof raw.expertId === 'string' ? raw.expertId : null,
    title: raw.title,
    proposedContent: raw.proposedContent,
    diffSummary: raw.diffSummary,
    evidenceHandle: raw.evidenceHandle,
    sourceSha256: raw.sourceSha256,
    relPath: raw.relPath,
    status: raw.status,
    createdAt: raw.createdAt,
    decidedAt: typeof raw.decidedAt === 'string' ? raw.decidedAt : null,
    decidedBy: typeof raw.decidedBy === 'string' ? raw.decidedBy : null,
  }
}

export function classifyFactFreshness(validUntil: string | null, nowMs = Date.now()): L1FactFreshness {
  if (validUntil === null || validUntil.trim() === '') return 'ACTIVE'
  const parsedMs = Date.parse(validUntil)
  if (Number.isNaN(parsedMs) || parsedMs <= nowMs) return 'EXPIRED_REQUOTE_NEEDED'
  return 'ACTIVE'
}

export interface TieredMemoryVault {
  listL0ConstitutionalRules(): readonly ConstitutionalRule[]
  getL0ConstitutionalRule(ruleId: string): ConstitutionalRule | null
  writeL0ConstitutionalRule(rule: unknown): never
  updateL0ConstitutionalRule(ruleId: string, patch: unknown): never
  deleteL0ConstitutionalRule(ruleId: string): never
  recordL1VerifiedFact(input: VerifiedBusinessFactInput): L1VerifiedFactView
  listL1VerifiedFacts(filter: {
    readonly matterId: string
    readonly skuCode?: string
    readonly market?: string
    readonly nowMs?: number
  }): readonly L1VerifiedFactView[]
  proposeL2KnowledgeDraft(input: ProposeL2DraftInput): L2KnowledgeDraftCard
  listL2KnowledgeDrafts(matterId?: string): readonly L2KnowledgeDraftCard[]
  approveL2DraftToRecallIndex(input: {
    readonly draftId: string
    readonly approvedBy: string
    readonly recallStore: RecallIndexSqlite
    readonly baseId?: string | null
    readonly nowIso?: string
  }): L2KnowledgeDraftCard
  rejectL2Draft(input: { readonly draftId: string; readonly rejectedBy: string; readonly nowIso?: string }): L2KnowledgeDraftCard
}

export function createTieredMemoryVault(options: {
  readonly sageRoot: string
  readonly ledgerStore: LedgerSqliteStore
}): TieredMemoryVault {
  const draftsPath = join(options.sageRoot, DATA_FILES.memoryL2Drafts)

  const loadDrafts = (): L2KnowledgeDraftCard[] => {
    const read = readEnvelope(draftsPath, L2_DRAFTS_SCHEMA, parseDraftCard)
    if (read === 'absent') return []
    if (read === 'invalid') throw new Error('tiered-memory-vault: l2 drafts envelope corrupted')
    return [...read]
  }

  const saveDrafts = (entries: readonly L2KnowledgeDraftCard[]): void => {
    if (!writeEnvelope(draftsPath, L2_DRAFTS_SCHEMA, entries)) {
      throw new Error('tiered-memory-vault: failed to persist l2 drafts envelope')
    }
  }

  return {
    listL0ConstitutionalRules() {
      return Object.values(CONSTITUTIONAL_L0_RULES)
    },
    getL0ConstitutionalRule(ruleId) {
      return Object.hasOwn(CONSTITUTIONAL_L0_RULES, ruleId) ? CONSTITUTIONAL_L0_RULES[ruleId]! : null
    },
    writeL0ConstitutionalRule() {
      throw new ConstitutionalMemoryError('write')
    },
    updateL0ConstitutionalRule(ruleId) {
      throw new ConstitutionalMemoryError('update', ruleId)
    },
    deleteL0ConstitutionalRule(ruleId) {
      throw new ConstitutionalMemoryError('delete', ruleId)
    },
    recordL1VerifiedFact(input) {
      const saved = options.ledgerStore.upsertVerifiedBusinessFact(input)
      return { ...saved, freshness: classifyFactFreshness(saved.validUntil) }
    },
    listL1VerifiedFacts(filter) {
      const evalNow = filter.nowMs ?? Date.now()
      return options.ledgerStore
        .listVerifiedBusinessFacts(filter)
        .map((fact) => ({ ...fact, freshness: classifyFactFreshness(fact.validUntil, evalNow) }))
    },
    proposeL2KnowledgeDraft(input) {
      const existing = loadDrafts()
      const taken = new Set(existing.map((d) => d.draftId))
      const draftId = mintId('L2DRF', taken)
      const createdAt = input.nowIso ?? new Date().toISOString()
      const card: L2KnowledgeDraftCard = {
        draftId,
        matterId: input.matterId,
        skuCode: input.skuCode ?? null,
        market: input.market ?? null,
        expertId: input.expertId ?? null,
        title: input.title,
        proposedContent: input.proposedContent,
        diffSummary: input.diffSummary,
        evidenceHandle: input.evidenceHandle,
        sourceSha256: input.sourceSha256,
        relPath: input.relPath ?? `knowledge/l2-promoted/${draftId}.md`,
        status: 'PENDING',
        createdAt,
        decidedAt: null,
        decidedBy: null,
      }
      saveDrafts([...existing, card])
      return card
    },
    listL2KnowledgeDrafts(matterId) {
      const all = loadDrafts()
      return matterId === undefined ? all : all.filter((d) => d.matterId === matterId)
    },
    approveL2DraftToRecallIndex(input) {
      const actor = input.approvedBy.trim()
      if (actor === '' || DISALLOWED_AUTOMATED_APPROVERS.has(actor.toLowerCase())) {
        throw new Error('ERR_L2_DRAFT_USER_APPROVAL_REQUIRED')
      }
      const existing = loadDrafts()
      const idx = existing.findIndex((d) => d.draftId === input.draftId)
      if (idx === -1) throw new Error(`l2 draft not found: ${input.draftId}`)
      const target = existing[idx]!
      const decidedAt = input.nowIso ?? new Date().toISOString()
      const approved: L2KnowledgeDraftCard = { ...target, status: 'APPROVED', decidedAt, decidedBy: actor }
      existing[idx] = approved
      saveDrafts(existing)
      input.recallStore.upsertDocument({
        docId: `l2:${approved.draftId}`,
        baseId: input.baseId ?? null,
        matterId: approved.matterId,
        skuCode: approved.skuCode,
        market: approved.market,
        expertId: approved.expertId,
        title: approved.title,
        relPath: approved.relPath,
        fileSha256: approved.sourceSha256,
        byteSize: Buffer.byteLength(approved.proposedContent, 'utf8'),
        bodyText: approved.proposedContent,
        indexedAt: decidedAt,
      })
      return approved
    },
    rejectL2Draft(input) {
      const existing = loadDrafts()
      const idx = existing.findIndex((d) => d.draftId === input.draftId)
      if (idx === -1) throw new Error(`l2 draft not found: ${input.draftId}`)
      const rejected: L2KnowledgeDraftCard = {
        ...existing[idx]!,
        status: 'REJECTED',
        decidedAt: input.nowIso ?? new Date().toISOString(),
        decidedBy: input.rejectedBy.trim() || 'user',
      }
      existing[idx] = rejected
      saveDrafts(existing)
      return rejected
    },
  }
}
