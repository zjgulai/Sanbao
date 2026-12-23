/**
 * MKB-06 (ADR-0588): Expert ↔ knowledge-base binding store (`knowledge/expert-bindings.json`)
 * and read-time merge over static seat recommendations (`assets/experts/expert-kb-recommendations.json`).
 */
import { closeSync, constants, existsSync, lstatSync, openSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import type {
  ExpertKnowledgeBindingRecord,
  KnowledgeBaseSummary,
  ResolvedExpertKnowledgeBinding,
} from '../../appservice/contracts.js'
import { isRecord } from '../../base/record.js'
import { writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import { readKnowledgeBases, type KnowledgeBaseCreate } from './knowledge-store.js'

const { O_NOFOLLOW, O_RDONLY } = constants

export const EXPERT_KB_BINDINGS_SCHEMA = 'sage.knowledge.expert-bindings.v1'

const EXPERT_ID_RE = /^(?:MGT|AGT|USR)-[A-Za-z0-9_-]{1,32}$/u
const SAFE_BASE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u

export interface StaticExpertKbSeat {
  readonly expertId: string
  readonly role: 'primary' | 'secondary'
  readonly rationale: string
}

export interface StaticExpertKbRecommendation {
  readonly serverName: string
  readonly displayName: string
  readonly unavailableFallbackText: string
  readonly seats: readonly StaticExpertKbSeat[]
}

export type ExpertBindingsRead =
  | { readonly state: 'read'; readonly entries: readonly ExpertKnowledgeBindingRecord[] }
  | { readonly state: 'unavailable'; readonly reason: 'knowledge-store-unavailable' }

export function expertKbBindingsPath(root: string): string {
  return join(root, DATA_FILES.knowledgeExpertBindings)
}

function normalizeServerKey(name: string): string {
  return name.trim().toLowerCase().replace(/-/g, '_')
}

export function canonicalMcpRecommendationKey(name: string): string {
  const key = normalizeServerKey(name)
  if (key.startsWith('kb_agent_qa_')) return 'kb_agent_qa'
  if (key.startsWith('kb_nativo_')) return 'kb_nativo'
  if (key.startsWith('content_audit_') || key === 'audit_brand_content') return 'content_audit'
  return key
}

function resolveDefaultRecommendationsPath(): string | null {
  const candidates = [
    '../../../../../assets/experts/expert-kb-recommendations.json',
    '../../../../assets/experts/expert-kb-recommendations.json',
    '../../../assets/experts/expert-kb-recommendations.json',
  ]
  for (const rel of candidates) {
    try {
      const candidate = fileURLToPath(new URL(rel, import.meta.url))
      if (existsSync(candidate)) return candidate
    } catch {
      // Ignore unresolvable relative URL candidates
    }
  }
  return null
}

export function loadStaticExpertKbRecommendations(recommendationsPath?: string): readonly StaticExpertKbRecommendation[] {
  const file = recommendationsPath ?? resolveDefaultRecommendationsPath()
  if (file === null || !existsSync(file)) return []
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (!isRecord(parsed) || !Array.isArray(parsed.recommendations)) return []
    const out: StaticExpertKbRecommendation[] = []
    for (const item of parsed.recommendations) {
      if (!isRecord(item) || typeof item.serverName !== 'string' || typeof item.displayName !== 'string') continue
      const seats: StaticExpertKbSeat[] = []
      if (Array.isArray(item.seats)) {
        for (const s of item.seats) {
          if (!isRecord(s) || typeof s.expertId !== 'string') continue
          if (s.role !== 'primary' && s.role !== 'secondary') continue
          seats.push({
            expertId: s.expertId,
            role: s.role,
            rationale: typeof s.rationale === 'string' ? s.rationale : '',
          })
        }
      }
      out.push({
        serverName: item.serverName,
        displayName: item.displayName,
        unavailableFallbackText: typeof item.unavailableFallbackText === 'string' ? item.unavailableFallbackText : '',
        seats,
      })
    }
    return out
  } catch {
    return []
  }
}

function parseBindingRecord(value: unknown): ExpertKnowledgeBindingRecord | null {
  if (!isRecord(value)) return null
  const { expertId, baseId, role, enabled, origin, updatedAt } = value
  if (typeof expertId !== 'string' || !EXPERT_ID_RE.test(expertId)) return null
  if (typeof baseId !== 'string' || !SAFE_BASE_ID.test(baseId)) return null
  if (role !== 'primary' && role !== 'secondary') return null
  if (typeof enabled !== 'boolean') return null
  if (origin !== 'recommended' && origin !== 'user') return null
  if (typeof updatedAt !== 'string' || Number.isNaN(Date.parse(updatedAt))) return null
  return { expertId, baseId, role, enabled, origin, updatedAt }
}

export function readExpertKnowledgeBindings(root: string): ExpertBindingsRead {
  const file = expertKbBindingsPath(root)
  let entry
  try {
    entry = lstatSync(file)
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT'
      ? { state: 'read', entries: [] }
      : { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  if (entry.isSymbolicLink() || !entry.isFile()) {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  try {
    const handle = openSync(file, O_RDONLY | O_NOFOLLOW)
    let raw = ''
    try {
      const bytes = readFileSync(handle)
      const decoded = bytes.toString('utf8')
      if (!Buffer.from(decoded, 'utf8').equals(bytes)) {
        return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
      }
      raw = decoded
    } finally {
      closeSync(handle)
    }
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed) || parsed.schemaVersion !== EXPERT_KB_BINDINGS_SCHEMA || !Array.isArray(parsed.entries)) {
      return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
    }
    const records: ExpertKnowledgeBindingRecord[] = []
    for (const item of parsed.entries) {
      const rec = parseBindingRecord(item)
      if (rec === null) return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
      records.push(rec)
    }
    return { state: 'read', entries: records }
  } catch {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
}

export function setExpertKnowledgeBinding(
  root: string,
  input: {
    readonly expertId: string
    readonly baseId: string
    readonly role: 'primary' | 'secondary'
    readonly enabled: boolean
    readonly origin?: 'recommended' | 'user'
  },
): KnowledgeBaseCreate {
  const expertId = input.expertId.trim()
  const baseId = input.baseId.trim()
  if (!EXPERT_ID_RE.test(expertId) || !SAFE_BASE_ID.test(baseId)) {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  const existing = readExpertKnowledgeBindings(root)
  if (existing.state !== 'read') return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  const savedAt = new Date().toISOString()
  const nextRecord: ExpertKnowledgeBindingRecord = {
    expertId,
    baseId,
    role: input.role,
    enabled: input.enabled,
    origin: input.origin ?? 'user',
    updatedAt: savedAt,
  }
  const nextEntries = [
    ...existing.entries.filter((item) => !(item.expertId === expertId && item.baseId === baseId)),
    nextRecord,
  ]
  const written = writeAtomicJson0600(expertKbBindingsPath(root), {
    schemaVersion: EXPERT_KB_BINDINGS_SCHEMA,
    updatedAt: savedAt,
    entries: nextEntries,
  })
  return written.ok
    ? { state: 'saved', baseId, savedAt }
    : { state: 'unavailable', reason: 'knowledge-store-unavailable' }
}

export function removeExpertKnowledgeBinding(
  root: string,
  input: { readonly expertId: string; readonly baseId: string },
): KnowledgeBaseCreate {
  const expertId = input.expertId.trim()
  const baseId = input.baseId.trim()
  if (!EXPERT_ID_RE.test(expertId) || !SAFE_BASE_ID.test(baseId)) {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  const existing = readExpertKnowledgeBindings(root)
  if (existing.state !== 'read') return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  const savedAt = new Date().toISOString()
  const nextEntries = existing.entries.filter((item) => !(item.expertId === expertId && item.baseId === baseId))
  const written = writeAtomicJson0600(expertKbBindingsPath(root), {
    schemaVersion: EXPERT_KB_BINDINGS_SCHEMA,
    updatedAt: savedAt,
    entries: nextEntries,
  })
  return written.ok
    ? { state: 'saved', baseId, savedAt }
    : { state: 'unavailable', reason: 'knowledge-store-unavailable' }
}

/** ADR-0581: canonical writer entry for AccessPlan ownership rollback restore. */
export function replaceExpertKnowledgeBindings(
  root: string,
  entries: readonly ExpertKnowledgeBindingRecord[],
): boolean {
  return writeAtomicJson0600(expertKbBindingsPath(root), {
    schemaVersion: EXPERT_KB_BINDINGS_SCHEMA,
    updatedAt: new Date().toISOString(),
    entries,
  }).ok
}

function findMatchingMcpBase(
  bases: readonly KnowledgeBaseSummary[],
  recommendedServerName: string,
): KnowledgeBaseSummary | undefined {
  const targetKey = normalizeServerKey(recommendedServerName)
  const exact = bases.find((base) => {
    if (base.kind !== 'mcp' || base.mcpBinding === undefined) return false
    if (normalizeServerKey(base.mcpBinding.mcpServerName) === targetKey) return true
    return base.mcpBinding.recommendedPresetRef !== undefined
      && normalizeServerKey(base.mcpBinding.recommendedPresetRef) === targetKey
  })
  if (exact !== undefined) return exact
  return bases.find((base) => {
    if (base.kind !== 'mcp' || base.mcpBinding === undefined) return false
    return canonicalMcpRecommendationKey(base.mcpBinding.mcpServerName) === targetKey
  })
}

function resolveExpertWithData(
  expertId: string,
  bases: readonly KnowledgeBaseSummary[],
  recs: readonly StaticExpertKbRecommendation[],
  overrides: readonly ExpertKnowledgeBindingRecord[],
): readonly ResolvedExpertKnowledgeBinding[] {
  const resolved: ResolvedExpertKnowledgeBinding[] = []
  const handledBaseIds = new Set<string>()
  const expertOverrides = overrides.filter((item) => item.expertId === expertId)

  for (const rec of recs) {
    const seat = rec.seats.find((s) => s.expertId === expertId)
    if (seat === undefined) continue
    const matchedBase = findMatchingMcpBase(bases, rec.serverName)
    if (matchedBase === undefined || matchedBase.mcpBinding === undefined) {
      resolved.push({
        expertId,
        baseId: null,
        serverName: rec.serverName,
        displayName: rec.displayName,
        role: seat.role,
        enabled: false,
        origin: 'recommended',
        configured: false,
        rationale: seat.rationale,
      })
      continue
    }
    handledBaseIds.add(matchedBase.baseId)
    const override = expertOverrides.find((item) => item.baseId === matchedBase.baseId)
    const configured = matchedBase.mcpBinding.connectorRemoved !== true
    resolved.push({
      expertId,
      baseId: matchedBase.baseId,
      serverName: matchedBase.mcpBinding.mcpServerName,
      displayName: matchedBase.name,
      role: override?.role ?? seat.role,
      enabled: configured ? (override?.enabled ?? true) : false,
      origin: override?.origin ?? 'recommended',
      configured,
      rationale: seat.rationale,
    })
  }

  for (const override of expertOverrides) {
    if (handledBaseIds.has(override.baseId)) continue
    const base = bases.find((b) => b.baseId === override.baseId)
    if (base === undefined) continue
    const configured = base.kind === 'mcp' ? base.mcpBinding?.connectorRemoved !== true : true
    resolved.push({
      expertId,
      baseId: base.baseId,
      serverName: base.kind === 'mcp' ? (base.mcpBinding?.mcpServerName ?? null) : null,
      displayName: base.name,
      role: override.role,
      enabled: configured ? override.enabled : false,
      origin: override.origin,
      configured,
    })
  }

  return resolved
}

export function resolveExpertKnowledgeBases(
  root: string,
  expertId: string,
  options?: {
    readonly bases?: readonly KnowledgeBaseSummary[]
    readonly recommendationsPath?: string
  },
): readonly ResolvedExpertKnowledgeBinding[] {
  const cleanId = expertId.trim()
  if (!EXPERT_ID_RE.test(cleanId)) return []
  const basesRead = options?.bases !== undefined
    ? { state: 'read' as const, bases: options.bases }
    : readKnowledgeBases(root)
  const bases = basesRead.state === 'read' ? basesRead.bases : []
  const recs = loadStaticExpertKbRecommendations(options?.recommendationsPath)
  const overridesRead = readExpertKnowledgeBindings(root)
  const overrides = overridesRead.state === 'read' ? overridesRead.entries : []
  return resolveExpertWithData(cleanId, bases, recs, overrides)
}

export function resolveAllExpertKnowledgeBindings(
  root: string,
  bases: readonly KnowledgeBaseSummary[],
  options?: { readonly recommendationsPath?: string },
): readonly ResolvedExpertKnowledgeBinding[] {
  const recs = loadStaticExpertKbRecommendations(options?.recommendationsPath)
  const overridesRead = readExpertKnowledgeBindings(root)
  const overrides = overridesRead.state === 'read' ? overridesRead.entries : []
  const expertIds = new Set<string>()
  for (const rec of recs) {
    for (const seat of rec.seats) expertIds.add(seat.expertId)
  }
  for (const override of overrides) {
    expertIds.add(override.expertId)
  }
  const all: ResolvedExpertKnowledgeBinding[] = []
  for (const expertId of [...expertIds].sort((a, b) => a.localeCompare(b, 'en'))) {
    all.push(...resolveExpertWithData(expertId, bases, recs, overrides))
  }
  return all
}
