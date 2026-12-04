/**
 * A19 candidate queue persistence.
 *
 * Leaf module: owns `$SAGE_ROOT/memory/candidates.json` (0600). The store's
 * confirm/dismiss path and the distillation path both need this IO, but the
 * distillation path also reads the store. Keeping the IO here makes the runtime
 * module graph a DAG: memory-candidates -> memory-store -> this module.
 */
import { join } from 'node:path'

import type { MemoryCategory, MemorySource } from '../../appservice/contracts.js'
import { readEnvelope, writeEnvelope } from '../../persistence/atomic-json-store.js'
import { isRecord } from '../../base/record.js'
import { DATA_FILES } from '../../persistence/data-files.js'

export const MEMORY_CANDIDATES_SCHEMA = 'sage.memory.candidates.v1'
export const MAX_MEMORY_CANDIDATES = 100
export const SAFE_CANDIDATE_ID = /^MCAND-[A-Za-z0-9]{8}$/u

export interface MemoryCandidateRecord {
  readonly candidateId: string
  readonly category: MemoryCategory
  readonly content: string
  readonly source: MemorySource
  readonly conflictMemoryId: string | null
  readonly distillModel: string
  readonly createdAt: string
}

export type MemoryCandidatesRead =
  | { readonly state: 'read'; readonly candidates: readonly MemoryCandidateRecord[] }
  | { readonly state: 'unavailable' }

export function memoryCandidatesPath(root: string): string {
  return join(root, DATA_FILES.memoryCandidates)
}

function parseCandidate(value: unknown): MemoryCandidateRecord | null {
  if (!isRecord(value)) return null
  const { candidateId, category, content, source, conflictMemoryId, distillModel, createdAt } = value
  if (typeof candidateId !== 'string' || !SAFE_CANDIDATE_ID.test(candidateId)) return null
  if (category !== 'about-me' && category !== 'recent-projects' && category !== 'lessons') return null
  if (typeof content !== 'string' || content.trim() === '' || content.length > 500) return null
  if (!isRecord(source) || typeof source.kind !== 'string' || typeof source.refId !== 'string' || typeof source.label !== 'string') return null
  if (conflictMemoryId !== null && (typeof conflictMemoryId !== 'string' || !/^MEM-[A-Za-z0-9]{8}$/u.test(conflictMemoryId))) return null
  if (typeof distillModel !== 'string' || distillModel.trim() === '') return null
  if (typeof createdAt !== 'string' || Number.isNaN(Date.parse(createdAt))) return null
  return {
    candidateId,
    category,
    content,
    source: { kind: source.kind, refId: source.refId, label: source.label },
    conflictMemoryId,
    distillModel,
    createdAt,
  }
}

export function readMemoryCandidates(root: string): MemoryCandidatesRead {
  const filePath = memoryCandidatesPath(root)
  const candidates = readEnvelope(filePath, MEMORY_CANDIDATES_SCHEMA, parseCandidate)
  if (candidates === 'absent') return { state: 'read', candidates: [] }
  if (candidates === 'invalid') return { state: 'unavailable' }
  return { state: 'read', candidates }
}

export function writeMemoryCandidates(root: string, entries: readonly MemoryCandidateRecord[]): boolean {
  const filePath = memoryCandidatesPath(root)
  return writeEnvelope(filePath, MEMORY_CANDIDATES_SCHEMA, entries)
}
