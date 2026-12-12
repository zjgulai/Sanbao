/**
 * T-W4-05 (WP11 / WP12 / A9): ownership layers, three access tiers and denied-evidence redaction.
 *
 * Ownership is **single-select** and never bubbles upward: an org member is not thereby a member
 * of a business domain; a domain member is not thereby a member of a scenario; another domain's
 * base stays inaccessible even when both domain ids are in the same organization.
 *
 * Access has three tiers (`retrieve / cite_external / write`). The official `sage_pack` layer is
 * read-only: it can be retrieved and cited, never written.
 *
 * Pure module: no node/electron/react imports.
 */
import type { KnowledgeOwnershipScope } from './evo-contracts.js'
import { KNOWLEDGE_ACCESS_TIERS, type KnowledgeAccessTier } from './evo-registry.js'

export const KNOWLEDGE_OWNERSHIP_LAYERS = Object.freeze([
  'personal',
  'org',
  'business_domain',
  'business_scenario',
  'company',
  'sage_pack',
] as const satisfies readonly KnowledgeOwnershipScope[])

export type KnowledgeOwnershipLayer = (typeof KNOWLEDGE_OWNERSHIP_LAYERS)[number]

export const OWNERSHIP_LAYER_LABELS: Readonly<Record<KnowledgeOwnershipLayer, string>> = Object.freeze({
  personal: '我的',
  org: '组织',
  business_domain: '业务域',
  business_scenario: '业务场景',
  company: '公司',
  sage_pack: 'Sage 知识包',
})

export interface KnowledgeActorGrants {
  /** The actor's own user id; only a personal base owned by this id is visible. */
  readonly userId: string
  readonly orgIds: readonly string[]
  readonly businessDomainIds: readonly string[]
  readonly businessScenarioIds: readonly string[]
  readonly companyIds: readonly string[]
}

export interface KnowledgeScopeDescriptor {
  readonly scope: KnowledgeOwnershipScope
  /**
   * The owner id of the selected layer: userId for `personal`, org/domain/scenario/company id for
   * the middle layers, and the literal `sage_pack` for the official package.
   */
  readonly ownerId: string
  /** Declared tiers. A missing tier is not granted. */
  readonly accessTiers: readonly KnowledgeAccessTier[]
}

/**
 * Exact-layer membership. A grant at one layer never answers for a different layer, which is the
 * "permission never bubbles upward" property made executable.
 */
export function canAccessKnowledge(actor: KnowledgeActorGrants, base: KnowledgeScopeDescriptor): boolean {
  switch (base.scope) {
    case 'personal':
      return base.ownerId !== '' && base.ownerId === actor.userId
    case 'org':
      return base.ownerId !== '' && actor.orgIds.includes(base.ownerId)
    case 'business_domain':
      return base.ownerId !== '' && actor.businessDomainIds.includes(base.ownerId)
    case 'business_scenario':
      return base.ownerId !== '' && actor.businessScenarioIds.includes(base.ownerId)
    case 'company':
      return base.ownerId !== '' && actor.companyIds.includes(base.ownerId)
    case 'sage_pack':
      return true
    default:
      return false
  }
}

/** Valid tiers only; the official package loses `write` unconditionally. */
export function effectiveAccessTiers(base: KnowledgeScopeDescriptor): readonly KnowledgeAccessTier[] {
  const granted = new Set(base.accessTiers.filter((tier) => KNOWLEDGE_ACCESS_TIERS.includes(tier)))
  if (base.scope === 'sage_pack') granted.delete('write')
  return KNOWLEDGE_ACCESS_TIERS.filter((tier) => granted.has(tier))
}

export function hasAccessTier(base: KnowledgeScopeDescriptor, tier: KnowledgeAccessTier): boolean {
  return effectiveAccessTiers(base).includes(tier)
}

export interface KnowledgeHit {
  readonly docId: string
  readonly docTitle: string
  readonly excerpt: string
  readonly allowed: boolean
}

export interface RedactedKnowledgeHits {
  /** Only allowed hits; a denied excerpt is dropped before it reaches the caller. */
  readonly visible: readonly KnowledgeHit[]
  readonly deniedCount: number
  /** The one sentence a surface may render for denied hits, or null when none were denied. */
  readonly deniedSentence: string | null
}

/**
 * A retrieval result may count denied hits, it may never carry their text. This function is the
 * boundary: excerpts of denied hits are not copied into `visible` at all.
 */
export function redactKnowledgeHits(hits: readonly KnowledgeHit[]): RedactedKnowledgeHits {
  const visible: KnowledgeHit[] = []
  let deniedCount = 0
  for (const hit of hits) {
    if (hit.allowed) visible.push({ docId: hit.docId, docTitle: hit.docTitle, excerpt: hit.excerpt, allowed: true })
    else deniedCount += 1
  }
  return { visible, deniedCount, deniedSentence: deniedEvidenceSentence(deniedCount) }
}

/** `"有 N 条你无权查看的依据"`; zero (or invalid) yields null. */
export function deniedEvidenceSentence(count: number): string | null {
  if (!Number.isSafeInteger(count) || count <= 0) return null
  return `有 ${String(count)} 条你无权查看的依据`
}

/** Stable 6-layer order for the knowledge centre. Unknown scopes sort last rather than vanish. */
export function ownershipLayerIndex(scope: string): number {
  const index = (KNOWLEDGE_OWNERSHIP_LAYERS as readonly string[]).indexOf(scope)
  return index === -1 ? KNOWLEDGE_OWNERSHIP_LAYERS.length : index
}
