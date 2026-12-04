/**
 * A19: Event-triggered Auto-Memory Distillation & 4-Check Candidate Queue.
 *
 * Stored in `$SAGE_ROOT/memory/candidates.json` (0600) — physically isolated from `memory/items.json`
 * so unapproved candidates NEVER enter `recallMemory` (prevents AP-SYNTH-T12-05 latent injection).
 *
 * Every distilled candidate must pass 4 deterministic gates before staging:
 * 1. Source provenance (`matterRef` non-empty).
 * 2. Canonical ISO timestamp.
 * 3. Conflict / duplicate check against active `items` and pending `candidates`.
 * 4. Outbound secret & PII sanitization (`redactOutboundSecrets` + credential pattern rejection).
 */
import { randomUUID } from 'node:crypto'

import type { MemoryCategory } from '../../appservice/contracts.js'
import { redactOutboundSecrets } from '../../product/models/relay-hub-engine.js'
import {
  MAX_MEMORY_CANDIDATES,
  readMemoryCandidates,
  writeMemoryCandidates,
  type MemoryCandidateRecord,
} from './memory-candidate-store.js'
import { readMemoryStore, type MemoryItemRecord } from './memory-store.js'

export {
  MAX_MEMORY_CANDIDATES,
  MEMORY_CANDIDATES_SCHEMA,
  SAFE_CANDIDATE_ID,
  memoryCandidatesPath,
  readMemoryCandidates,
  writeMemoryCandidates,
} from './memory-candidate-store.js'
export type { MemoryCandidateRecord, MemoryCandidatesRead } from './memory-candidate-store.js'

function tokenSet(text: string): Set<string> {
  const clean = text.toLowerCase().replace(/\s+/gu, '')
  const out = new Set<string>()
  for (let i = 0; i + 1 < clean.length; i += 1) out.add(clean.slice(i, i + 2))
  if (out.size === 0 && clean.length === 1) out.add(clean)
  return out
}

function jaccardOverlap(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0
  let inter = 0
  for (const item of a) if (b.has(item)) inter += 1
  return inter / (a.size + b.size - inter)
}

const PREF_HINT = /偏好|习惯|以后都|统一用|默认按|不要用|必须先|禁止|切记|教训|踩坑/u
const ABOUT_HINT = /我们公司|主营|目标市场|主力渠道|我的角色|负责/u
const PII_SECRET_HINT = /\b(?:password|passwd|secret|api[_-]?key|private[_-]?key|bearer\s+[A-Za-z0-9._-]+)\b|密码是/iu

function classifyCandidate(text: string): MemoryCategory {
  if (ABOUT_HINT.test(text)) return 'about-me'
  if (PREF_HINT.test(text)) return 'lessons'
  return 'recent-projects'
}

/**
 * A19: Extract & 4-check validate candidate memories at turn completion when `autoMemory` is enabled.
 */
export function distillTurnMemoryCandidates(root: string, input: {
  readonly matterRef: string
  readonly goalText: string
  readonly assistantReply?: string | null
  readonly now?: string
}):
  | { readonly state: 'skipped'; readonly reason: 'auto-memory-disabled' | 'invalid-provenance' | 'nothing-distillable' }
  | { readonly state: 'staged'; readonly added: readonly MemoryCandidateRecord[] }
  | { readonly state: 'unavailable' } {
  // Check 1: Source provenance
  const matterRef = input.matterRef.trim()
  if (matterRef === '') return { state: 'skipped', reason: 'invalid-provenance' }

  const store = readMemoryStore(root)
  if (store.state !== 'read') return { state: 'unavailable' }
  if (!store.settings.autoMemory) return { state: 'skipped', reason: 'auto-memory-disabled' }

  const existingCandidates = readMemoryCandidates(root)
  if (existingCandidates.state !== 'read') return { state: 'unavailable' }

  // Check 2: Canonical ISO timestamp
  const createdAt = input.now ?? new Date().toISOString()
  if (Number.isNaN(Date.parse(createdAt))) return { state: 'skipped', reason: 'invalid-provenance' }

  // Extract concise, non-ephemeral candidate statements (goal summary + explicit preference/lesson lines)
  const rawGoal = input.goalText.replace(/<sage_context_bar>[\s\S]*?<\/sage_context_bar>/gu, '').trim()
  const rawSnippets: string[] = []
  if (rawGoal.length >= 8) {
    const firstSentence = rawGoal.split(/[。\n！？!?]/u)[0]?.trim() ?? ''
    if (firstSentence.length >= 8) rawSnippets.push(firstSentence.slice(0, 240))
  }
  if (typeof input.assistantReply === 'string' && input.assistantReply.trim() !== '') {
    for (const line of input.assistantReply.split('\n')) {
      const cleaned = line.replace(/^[-*>#\d.\s]+/u, '').trim()
      if (cleaned.length >= 12 && cleaned.length <= 240 && PREF_HINT.test(cleaned)) {
        rawSnippets.push(cleaned)
        if (rawSnippets.length >= 3) break
      }
    }
  }

  const staged: MemoryCandidateRecord[] = []
  const takenIds = new Set(existingCandidates.candidates.map((c) => c.candidateId))

  for (const snippet of rawSnippets.slice(0, 3)) {
    // Check 4: Privacy & Secret Sanitization
    if (PII_SECRET_HINT.test(snippet)) continue
    const redacted = redactOutboundSecrets(snippet)
    if (redacted.redactedCount > 0) continue
    const sanitized = redacted.redactedText.trim()
    if (sanitized.length < 8 || sanitized.length > 500) continue

    // Check 3: Conflict & Duplicate detection against active items and pending candidates
    const candidateTokens = tokenSet(sanitized)
    const duplicatePending = existingCandidates.candidates.some((c) =>
      c.content === sanitized || jaccardOverlap(candidateTokens, tokenSet(c.content)) >= 0.85)
    if (duplicatePending) continue

    let conflictMemoryId: string | null = null
    let exactActive = false
    for (const item of store.items as readonly MemoryItemRecord[]) {
      if (item.content === sanitized) { exactActive = true; break }
      const overlap = jaccardOverlap(candidateTokens, tokenSet(item.content))
      if (overlap >= 0.9) { exactActive = true; break }
      if (overlap >= 0.55 && conflictMemoryId === null) conflictMemoryId = item.memoryId
    }
    if (exactActive) continue

    let candidateId = ''
    for (let i = 0; i < 8; i += 1) {
      const candidate = `MCAND-${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`
      if (!takenIds.has(candidate)) { candidateId = candidate; takenIds.add(candidate); break }
    }
    if (candidateId === '') continue

    staged.push({
      candidateId,
      category: classifyCandidate(sanitized),
      content: sanitized,
      source: { kind: 'auto-distill', refId: matterRef.slice(0, 120), label: `自动提炼 · ${matterRef.slice(0, 24)}` },
      conflictMemoryId,
      distillModel: store.settings.distillModel,
      createdAt,
    })
  }

  if (staged.length === 0) return { state: 'skipped', reason: 'nothing-distillable' }

  const merged = [...staged, ...existingCandidates.candidates].slice(0, MAX_MEMORY_CANDIDATES)
  if (!writeMemoryCandidates(root, merged)) return { state: 'unavailable' }
  return { state: 'staged', added: staged }
}
