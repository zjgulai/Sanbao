/**
 * T-W4-05 (WP11 / A9) + Wave R3 (Stitch 2.7 `app_39`): the knowledge centre's six-layer ownership
 * arrangement with an interactive layer filter strip.
 *
 * The order is fixed: 我的 → 组织 → 业务域 → 业务场景 → 公司 → Sage 知识包. A base belongs to
 * exactly one layer; the card renderer stays in `observed-pages.tsx` so this file owns only the
 * grouping, layer filter strip, and the tier sentence.
 *
 * The declared scope comes from the wire when present. Local bases that predate the field map
 * honestly: a `user` base is 我的, a `workspace` base is 组织. No other layer is invented.
 */
import { useState, type ReactNode } from 'react'

import {
  BUSINESS_SCENARIO_CATEGORIES,
  getScenarioById,
  type BusinessScenarioId,
} from '../../../../domain/business-scenarios-catalog.js'
import type { DesktopKnowledgeBase } from '../client/client.js'
import { useDesktopLocale } from '../ui/i18n.js'
import type { KnowledgeOwnershipScope } from '../../../../domain/evo-contracts.js'
import { KNOWLEDGE_OWNERSHIP_LAYERS, effectiveAccessTiers } from '../../../../domain/knowledge-access.js'
import { OWNERSHIP_LABELS } from './knowledge-scope-copy.js'
import type { KnowledgeAccessTier } from '../../../../domain/evo-registry.js'

const TIER_LABELS: Readonly<Record<KnowledgeAccessTier, string>> = {
  retrieve: '可检索',
  cite_external: '可引用',
  write: '可写入',
}

const LAYER_HINTS: Readonly<Record<KnowledgeOwnershipScope, string>> = {
  personal: '个人私有，支持检索、引用与写入',
  org: '组织共享，支持企业补注',
  business_domain: '业务域隔离，权限不向上冒',
  business_scenario: '经营场景专属，按需引用',
  company: '公司公共基线',
  sage_pack: '官方只读；企业补注请放在「组织」层',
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
  const locale = useDesktopLocale()
  const [activeLayer, setActiveLayer] = useState<'all' | KnowledgeOwnershipScope>('all')
  const [scenarioFilter, setScenarioFilter] = useState<'all' | BusinessScenarioId>('all')
  const visibleLayers = activeLayer === 'all'
    ? KNOWLEDGE_OWNERSHIP_LAYERS
    : KNOWLEDGE_OWNERSHIP_LAYERS.filter((layer) => layer === activeLayer)

  const selectLayer = (layer: 'all' | KnowledgeOwnershipScope): void => {
    setActiveLayer(layer)
    if (layer !== 'business_scenario') setScenarioFilter('all')
  }

  return <div role="group" aria-label="知识库列表">
    <div className="kb-layer-strip" role="group" aria-label="知识库归属层级概览">
      <button type="button" className="kb-layer-pill" aria-pressed={activeLayer === 'all'}
        aria-label="筛选归属层级 全部层级"
        onClick={() => selectLayer('all')}>
        {`全部层级 · ${String(bases.length)}`}
      </button>
      {KNOWLEDGE_OWNERSHIP_LAYERS.map((layer) => {
        const count = bases.filter((base) => ownershipOf(base) === layer).length
        return <button key={layer} type="button" className="kb-layer-pill"
          aria-pressed={activeLayer === layer}
          aria-label={`筛选归属层级 ${OWNERSHIP_LABELS[layer]}`}
          onClick={() => selectLayer(layer)}>
          {`${OWNERSHIP_LABELS[layer]} · ${String(count)}`}
        </button>
      })}
    </div>
    {activeLayer === 'business_scenario'
      ? <div className="sg-facet-row" role="group" aria-label={locale === 'en' ? 'Business scenario knowledge filter' : '经营场景知识筛选'}>
        <button type="button" className="sg-facet-chip" aria-pressed={scenarioFilter === 'all'}
          onClick={() => setScenarioFilter('all')}>
          {locale === 'en' ? 'All scenarios' : '全部经营场景'}
        </button>
        {BUSINESS_SCENARIO_CATEGORIES.map((category) => (
          <button key={category.id} type="button" className="sg-facet-chip"
            aria-pressed={scenarioFilter === category.id}
            onClick={() => setScenarioFilter(category.id)}>
            {locale === 'en' ? category.shortNameEn : category.nameZh}
          </button>
        ))}
      </div>
      : null}
    {visibleLayers.map((layer) => {
      const layerBases = bases.filter((base) => ownershipOf(base) === layer)
      const activeScenarioCategory = layer === 'business_scenario' && scenarioFilter !== 'all'
        ? getScenarioById(scenarioFilter)
        : null
      const group = activeScenarioCategory === null
        ? layerBases
        : layerBases.filter((base) =>
          base.name.includes(activeScenarioCategory.nameZh)
          || base.path.includes(activeScenarioCategory.id)
          || base.name.toLowerCase().includes(activeScenarioCategory.nameEn.toLowerCase()))
      return <section key={layer} className="partition-group" data-ownership-layer={layer}
        aria-label={`${OWNERSHIP_LABELS[layer]}知识库`}>
        <h2 className="partition-group-title">
          {OWNERSHIP_LABELS[layer]}
          <span className="partition-group-count">{String(group.length)}</span>
          <small className="kb-layer-hint">{LAYER_HINTS[layer]}</small>
        </h2>
        {group.length === 0
          ? <p className="page-note">暂无</p>
          : <ul className="knowledge-bases">{group.map((base) => renderBase(base))}</ul>}
      </section>
    })}
  </div>
}
