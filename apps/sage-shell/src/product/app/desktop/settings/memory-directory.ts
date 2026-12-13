/** Renderer-side contract for the memory route (`/.sage/memory`, Figma S070).
 *  The wire shapes mirror `src/main/memory/memory-store.ts` records; main owns persistence,
 *  this module owns only the read/write side the settings pane consumes. */

import type { MemoryCategory, MemorySource } from '../../../../appservice/contracts.js'

export { MEMORY_CATEGORY_LABELS } from '../../../../appservice/contracts.js'
export type { MemoryCategory, MemorySource } from '../../../../appservice/contracts.js'

export interface MemoryItemEntry {
  readonly memoryId: string
  readonly category: MemoryCategory
  readonly content: string
  readonly source: MemorySource
  readonly status: 'active'
  readonly createdAt: string
  readonly updatedAt: string
}

/** A16: one lesson proposal. Drafts never enter the recall chain; promotion requires an A03
 *  regression evidence reference. `proposals: null` on the read means the ledger was
 *  unreadable — a named absence, never an empty list. */
export interface MemoryProposalEntry {
  readonly proposalId: string
  readonly clusterKey: string
  readonly content: string
  readonly sampleRefs: readonly string[]
  readonly status: 'draft' | 'promoted' | 'discarded'
  readonly regressionEvidenceRef: string | null
  readonly promotedMemoryId: string | null
  readonly createdAt: string
  readonly updatedAt: string
}

export interface MemoryCandidateEntry {
  readonly candidateId: string
  readonly category: MemoryCategory
  readonly content: string
  readonly source: MemorySource
  readonly conflictMemoryId: string | null
  readonly distillModel: string
  readonly createdAt: string
}

export interface MemorySettingsEntry {
  readonly autoMemory: boolean
  readonly distillModel: string
  readonly recallEnabled: boolean
  readonly promptOnNewMemory?: boolean
}

export type MemoryReadResult =
  | {
    readonly state: 'read'
    readonly items: readonly MemoryItemEntry[]
    readonly settings: MemorySettingsEntry
    /** A16: absent when the producer predates the ledger; null when it was unreadable. */
    readonly proposals?: readonly MemoryProposalEntry[] | null
    /** A19: auto-distilled candidates awaiting human confirmation; null when unreadable. */
    readonly candidates?: readonly MemoryCandidateEntry[] | null
    readonly capturedAt?: string
  }
  | { readonly state: 'unavailable'; readonly code?: string }

export async function fetchMemory(): Promise<MemoryReadResult> {
  try {
    const response = await fetch('/.sage/memory')
    const body = await response.json() as { state?: string, code?: string } & Partial<Extract<MemoryReadResult, { state: 'read' }>>
    if (body.state !== 'read' || !Array.isArray(body.items) || body.settings === undefined) {
      return { state: 'unavailable', ...(body.code === undefined ? {} : { code: body.code }) }
    }
    const proposals = Array.isArray(body.proposals)
      ? body.proposals as readonly MemoryProposalEntry[]
      : body.proposals === null ? null : undefined
    const candidates = Array.isArray(body.candidates)
      ? body.candidates as readonly MemoryCandidateEntry[]
      : body.candidates === null ? null : undefined
    return {
      state: 'read',
      items: body.items,
      settings: body.settings,
      ...(proposals === undefined ? {} : { proposals }),
      ...(candidates === undefined ? {} : { candidates }),
      ...(body.capturedAt === undefined ? {} : { capturedAt: body.capturedAt }),
    }
  } catch {
    return { state: 'unavailable' }
  }
}

export async function postMemory(body: Record<string, unknown>): Promise<{ readonly state: string, readonly id?: string, readonly code?: string, readonly message?: string }> {
  const response = await fetch('/.sage/memory', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return await response.json() as { state: string, id?: string, code?: string, message?: string }
}
