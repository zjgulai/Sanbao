/** A16 (ADR-0501): the lesson-proposal ledger — the drafts side of the experience loop.
 *
 *   $SAGE_ROOT/memory/proposals.json   (0600, schema `sage.evolution.proposals.v1`)
 *
 * A proposal is generated from a cluster of repeated Playbook step failures and STAYS OUT of
 * the recall chain: `memory/items.json` is the only file A05 reads, so an unpromoted draft can
 * never be injected into a prompt. Promotion is a human act that requires an A03 regression
 * evidence reference and appends the lesson to the items store (done by the memory store, which
 * owns that file). This store only records the proposal lifecycle.
 *
 * Fail closed: an unreadable file reads as `unavailable`, never as an empty ledger.
 */
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

import { REGRESSION_EVIDENCE_REF, type EvolutionProposalCarrier, type MemoryProposalView } from '../../appservice/contracts.js'
import { verifyImmutableEvolutionTarget } from './evolution-verifier.js'
import { readEnvelope, writeEnvelope } from '../../persistence/atomic-json-store.js'
import { isRecord } from '../../base/record.js'
import { isIso } from '../../base/time.js'
import { DATA_FILES } from '../../persistence/data-files.js'

const CARRIERS = new Set<EvolutionProposalCarrier>(['memory', 'workspace-rule', 'skill-md', 'model-routing'])

export const PROPOSALS_SCHEMA = 'sage.evolution.proposals.v1'
const MAX_PROPOSALS = 200
const MAX_CLUSTER_KEY = 200
const MAX_CONTENT = 500
const MAX_SAMPLE_REFS = 5
const MAX_SAMPLE_REF = 120
const SAFE_PROPOSAL_ID = /^PROP-[A-Za-z0-9]{8}$/u

const bounded = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= max

export function proposalsPath(root: string): string {
  return join(root, DATA_FILES.memoryProposals)
}

export type ProposalRead =
  | { readonly state: 'read', readonly proposals: readonly MemoryProposalView[] }
  | { readonly state: 'unavailable' }

export type ProposalWriteOutcome =
  | { readonly state: 'saved', readonly proposal: MemoryProposalView }
  | { readonly state: 'rejected', readonly code: string }
  | { readonly state: 'unavailable' }

function parseProposal(value: unknown): MemoryProposalView | null {
  if (!isRecord(value)) return null
  const { proposalId, clusterKey, content, sampleRefs, status, regressionEvidenceRef, promotedMemoryId, createdAt, updatedAt } = value
  if (typeof proposalId !== 'string' || !SAFE_PROPOSAL_ID.test(proposalId)) return null
  if (!bounded(clusterKey, MAX_CLUSTER_KEY) || !bounded(content, MAX_CONTENT)) return null
  if (!Array.isArray(sampleRefs) || sampleRefs.length > MAX_SAMPLE_REFS
    || !sampleRefs.every((ref) => typeof ref === 'string' && ref.length <= MAX_SAMPLE_REF)) return null
  if (status !== 'draft' && status !== 'promoted' && status !== 'discarded') return null
  if (!(regressionEvidenceRef === null
    || (typeof regressionEvidenceRef === 'string' && REGRESSION_EVIDENCE_REF.test(regressionEvidenceRef)))) return null
  if (!(promotedMemoryId === null || (typeof promotedMemoryId === 'string' && /^MEM-[A-Za-z0-9]{8}$/u.test(promotedMemoryId)))) return null
  if (!isIso(createdAt) || !isIso(updatedAt)) return null
  if (value.carrier !== undefined && (typeof value.carrier !== 'string' || !CARRIERS.has(value.carrier as EvolutionProposalCarrier))) return null
  if (value.targetRef !== undefined && value.targetRef !== null && (typeof value.targetRef !== 'string' || value.targetRef.length > 240)) return null
  if (value.minimalDiff !== undefined && value.minimalDiff !== null && (typeof value.minimalDiff !== 'string' || value.minimalDiff.length > 8192)) return null
  return {
    proposalId, clusterKey, content,
    sampleRefs: [...sampleRefs] as string[],
    status,
    regressionEvidenceRef,
    promotedMemoryId,
    createdAt, updatedAt,
    ...(value.carrier === undefined ? {} : { carrier: value.carrier as EvolutionProposalCarrier }),
    ...(value.targetRef === undefined ? {} : { targetRef: value.targetRef as string | null }),
    ...(value.minimalDiff === undefined ? {} : { minimalDiff: value.minimalDiff as string | null }),
  }
}

export function readProposals(root: string): ProposalRead {
  const filePath = proposalsPath(root)
  const proposals = readEnvelope(filePath, PROPOSALS_SCHEMA, parseProposal)
  if (proposals === 'absent') return { state: 'read', proposals: [] }
  if (proposals === 'invalid') return { state: 'unavailable' }
  return { state: 'read', proposals }
}

function writeProposals(root: string, proposals: readonly MemoryProposalView[]): boolean {
  const filePath = proposalsPath(root)
  return writeEnvelope(filePath, PROPOSALS_SCHEMA, proposals)
}

export function createProposal(
  root: string,
  input: {
    readonly clusterKey: string
    readonly content: string
    readonly sampleRefs: readonly string[]
    readonly carrier?: EvolutionProposalCarrier
    readonly targetRef?: string | null
    readonly minimalDiff?: string | null
  },
): ProposalWriteOutcome {
  const current = readProposals(root)
  if (current.state !== 'read') return { state: 'unavailable' }
  if (current.proposals.length >= MAX_PROPOSALS) return { state: 'rejected', code: 'proposal-capacity-exceeded' }
  if (!bounded(input.clusterKey, MAX_CLUSTER_KEY) || !bounded(input.content, MAX_CONTENT)
    || input.sampleRefs.length > MAX_SAMPLE_REFS
    || !input.sampleRefs.every((ref) => typeof ref === 'string' && ref.length <= MAX_SAMPLE_REF)) {
    return { state: 'rejected', code: 'proposal-input-invalid' }
  }
  const rulerCheck = verifyImmutableEvolutionTarget(input.targetRef, input.minimalDiff)
  if (!rulerCheck.ok) {
    return { state: 'rejected', code: rulerCheck.code }
  }
  const now = new Date().toISOString()
  const proposal: MemoryProposalView = {
    proposalId: `PROP-${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`,
    clusterKey: input.clusterKey.trim(),
    content: input.content.trim(),
    sampleRefs: [...input.sampleRefs],
    status: 'draft',
    regressionEvidenceRef: null,
    promotedMemoryId: null,
    createdAt: now,
    updatedAt: now,
    ...(input.carrier === undefined ? {} : { carrier: input.carrier }),
    ...(input.targetRef === undefined ? {} : { targetRef: input.targetRef }),
    ...(input.minimalDiff === undefined ? {} : { minimalDiff: input.minimalDiff }),
  }
  // A repeated cluster must not pile up identical drafts; the same cluster key is one draft.
  if (current.proposals.some((entry) => entry.status === 'draft' && entry.clusterKey === proposal.clusterKey)) {
    return { state: 'rejected', code: 'proposal-duplicate' }
  }
  return writeProposals(root, [...current.proposals, proposal])
    ? { state: 'saved', proposal }
    : { state: 'unavailable' }
}

export function discardProposal(root: string, proposalId: string): ProposalWriteOutcome {
  const current = readProposals(root)
  if (current.state !== 'read') return { state: 'unavailable' }
  const target = current.proposals.find((entry) => entry.proposalId === proposalId)
  if (target === undefined) return { state: 'rejected', code: 'proposal-not-found' }
  if (target.status !== 'draft') return { state: 'rejected', code: 'proposal-not-draft' }
  const updated: MemoryProposalView = { ...target, status: 'discarded', updatedAt: new Date().toISOString() }
  return writeProposals(root, current.proposals.map((entry) => entry.proposalId === proposalId ? updated : entry))
    ? { state: 'saved', proposal: updated }
    : { state: 'unavailable' }
}

/** Marks one draft promoted. Called by the memory store AFTER the lesson was appended there,
 *  so a promoted proposal always names the memory item it produced. */
export function markProposalPromoted(
  root: string,
  input: { readonly proposalId: string, readonly regressionEvidenceRef: string, readonly memoryId: string },
): ProposalWriteOutcome {
  const current = readProposals(root)
  if (current.state !== 'read') return { state: 'unavailable' }
  const target = current.proposals.find((entry) => entry.proposalId === input.proposalId)
  if (target === undefined) return { state: 'rejected', code: 'proposal-not-found' }
  if (target.status !== 'draft') return { state: 'rejected', code: 'proposal-not-draft' }
  const updated: MemoryProposalView = {
    ...target,
    status: 'promoted',
    regressionEvidenceRef: input.regressionEvidenceRef,
    promotedMemoryId: input.memoryId,
    updatedAt: new Date().toISOString(),
  }
  return writeProposals(root, current.proposals.map((entry) => entry.proposalId === input.proposalId ? updated : entry))
    ? { state: 'saved', proposal: updated }
    : { state: 'unavailable' }
}
