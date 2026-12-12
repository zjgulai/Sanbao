/**
 * T-W4-05 (WP11 / A9): the knowledge centre's six-layer ownership arrangement.
 *
 * The order is fixed: 我的 → 组织 → 业务域 → 业务场景 → 公司 → Sage 知识包. A base belongs to
 * exactly one layer; the card renderer stays in `observed-pages.tsx` so this file owns only the
 * grouping and the tier sentence.
 *
 * The declared scope comes from the wire when present. Local bases that predate the field map
 * honestly: a `user` base is 我的, a `workspace` base is 组织. No other layer is invented.
 */
import type { ReactNode } from 'react'

import type { DesktopKnowledgeBase } from '../client/client.js'
import type { KnowledgeOwnershipScope } from '../../../../domain/evo-contracts.js'
import { KNOWLEDGE_OWNERSHIP_LAYERS, OWNERSHIP_LAYER_LABELS, effectiveAccessTiers } from '../../../../domain/knowledge-access.js'
import type { KnowledgeAccessTier } from '../../../../domain/evo-registry.js'

const TIER_LABELS: Readonly<Record<KnowledgeAccessTier, string>> = {
  retrieve: '可检索',
  cite_external: '可引用',
  write: '可写入',
}

export function ownershipOf(base: DesktopKnowledgeBase): KnowledgeOwnershipScope {
  const declared = base.ownershipScope ?? base.mcpBinding?.ownershipScope
  if (declared !== undefined) return declared
  return base.scope === 'user' ? 'personal' : 'org'
}

export function accessTiersOf(base: DesktopKnowledgeBase): readonly KnowledgeAccessTier[] {
  const scope = ownershipOf(base)
  const declared = base.accessTiers
  if (declared !== undefined) return effectiveAccessTiers({ scope, ownerId: '', accessTiers: declared })
  // Local owner-written bases carry all three; shared layers default to read + cite only and
  // must be granted `write` explicitly by the server.
  return scope === 'personal'
    ? ['retrieve', 'cite_external', 'write']
    : ['retrieve', 'cite_external']
}

export function accessTierText(base: DesktopKnowledgeBase): string {
  return accessTiersOf(base).map((tier) => TIER_LABELS[tier]).join(' · ')
}

export function readableOnly(base: DesktopKnowledgeBase): boolean {
  return ownershipOf(base) === 'sage_pack'
}

export function KnowledgeOwnershipGroups({ bases, renderBase }: {
  readonly bases: readonly DesktopKnowledgeBase[]
  readonly renderBase: (base: DesktopKnowledgeBase) => ReactNode
}): ReactNode {
  return <div role="group" aria-label="知识库列表">
    {KNOWLEDGE_OWNERSHIP_LAYERS.map((layer) => {
      const group = bases.filter((base) => ownershipOf(base) === layer)
      return <section key={layer} className="partition-group" data-ownership-layer={layer}
        aria-label={`${OWNERSHIP_LAYER_LABELS[layer]}知识库`}>
        <h2 className="partition-group-title">
          {OWNERSHIP_LAYER_LABELS[layer]}
          <span className="partition-group-count">{String(group.length)}</span>
          {layer === 'sage_pack' ? <small className="page-note">官方只读；企业补注请放在「组织」层</small> : null}
        </h2>
        {group.length === 0
          ? <p className="page-note">暂无</p>
          : <ul className="knowledge-bases">{group.map((base) => renderBase(base))}</ul>}
      </section>
    })}
  </div>
}
