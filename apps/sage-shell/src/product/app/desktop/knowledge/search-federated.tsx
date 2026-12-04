/**
 * F05 (Figma 帧 26 · 2468:43 / 2426:767): 9-Category Unified Federated Search helpers & views.
 */
import type { ReactNode } from 'react'
import { EXPERT_REGISTRY } from '../../../expert-registry.generated.js'
import type { DesktopArtifacts, DesktopMatterList, DesktopReadoutKnowledge } from '../client/client.js'
import { presetSkillCatalog } from '../extensions/preset-skills.js'

export type SearchFilter =
  | 'all'
  | 'matter'
  | 'session'
  | 'knowledge'
  | 'expert'
  | 'skill'
  | 'artifact'
  | 'inbox'
  | 'page'

export const SEARCH_FILTERS: readonly { readonly id: SearchFilter; readonly label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'matter', label: '事项' },
  { id: 'session', label: '会话' },
  { id: 'knowledge', label: '资料' },
  { id: 'expert', label: '专家' },
  { id: 'skill', label: '技能' },
  { id: 'artifact', label: '成果' },
  { id: 'inbox', label: '收件' },
  { id: 'page', label: '页面' },
]

export interface FederatedHit {
  readonly id: string
  readonly title: string
  readonly subtitle: string
  readonly category: Exclude<SearchFilter, 'all' | 'matter' | 'session' | 'page'>
}

export interface FederatedSearchInputs {
  readonly readoutKnowledge?: DesktopReadoutKnowledge | undefined
  readonly artifacts?: DesktopArtifacts | undefined
  readonly matterList?: DesktopMatterList | undefined
  readonly onRetrySource?: (() => void) | undefined
  readonly onOpenPage?: ((page: string) => void) | undefined
  readonly onOpenMatter?: ((matterRef: string) => void) | undefined
}

export function computeFederatedHits(query: string, inputs: FederatedSearchInputs) {
  const needle = query.trim().toLowerCase()
  if (needle === '') {
    return {
      knowledge: inputs.readoutKnowledge?.state === 'unavailable' ? 'unavailable' as const : [] as readonly FederatedHit[],
      experts: [] as readonly FederatedHit[],
      skills: [] as readonly FederatedHit[],
      artifacts: inputs.artifacts?.state === 'unavailable' ? 'unavailable' as const : [] as readonly FederatedHit[],
      inbox: inputs.matterList?.state === 'unavailable' ? 'unavailable' as const : [] as readonly FederatedHit[],
    }
  }

  const knowledge: readonly FederatedHit[] | 'unavailable' = inputs.readoutKnowledge === undefined
    ? []
    : inputs.readoutKnowledge.state === 'unavailable'
      ? 'unavailable'
      : inputs.readoutKnowledge.bases
          .filter((b) => b.name.toLowerCase().includes(needle) || b.path.toLowerCase().includes(needle))
          .slice(0, 10)
          .map((b) => ({
            id: b.baseId,
            title: b.name,
            subtitle: `${String(b.documentCount)} 条资料${b.citationEnabled === false ? ' · 引用关闭态' : ''}`,
            category: 'knowledge' as const,
          }))

  const experts: readonly FederatedHit[] = EXPERT_REGISTRY.experts
    .filter((e) => e.alias.toLowerCase().includes(needle) || e.title.toLowerCase().includes(needle) || e.mission.toLowerCase().includes(needle))
    .slice(0, 8)
    .map((e) => ({
      id: e.id,
      title: `${e.alias} · ${e.title}`,
      subtitle: e.mission,
      category: 'expert' as const,
    }))

  const allSkills = presetSkillCatalog().groups.flatMap((g) => g.skills)
  const skills: readonly FederatedHit[] = allSkills
    .filter((s) => s.title.toLowerCase().includes(needle) || (s.summary ?? '').toLowerCase().includes(needle) || s.id.toLowerCase().includes(needle))
    .slice(0, 8)
    .map((s) => ({
      id: s.id,
      title: s.title,
      subtitle: s.summary ?? s.id,
      category: 'skill' as const,
    }))

  const artifacts: readonly FederatedHit[] | 'unavailable' = inputs.artifacts === undefined
    ? []
    : inputs.artifacts.state === 'unavailable'
      ? 'unavailable'
      : inputs.artifacts.cards
          .filter((c) => c.name.toLowerCase().includes(needle) || c.kind.toLowerCase().includes(needle))
          .slice(0, 8)
          .map((c) => ({
            id: c.artifactId,
            title: c.name,
            subtitle: `成果 · ${c.kind}`,
            category: 'artifact' as const,
          }))

  const inbox: readonly FederatedHit[] | 'unavailable' = inputs.matterList === undefined
    ? []
    : inputs.matterList.state === 'unavailable'
      ? 'unavailable'
      : inputs.matterList.items
          .filter((m) => m.partition === 'action' && m.title.toLowerCase().includes(needle))
          .slice(0, 8)
          .map((m) => ({
            id: m.matterRef ?? m.title,
            title: m.title,
            subtitle: '收件待办',
            category: 'inbox' as const,
          }))

  return { knowledge, experts, skills, artifacts, inbox }
}

export function FederatedSectionView({
  label,
  hits,
  onRetry,
  onActivate,
}: {
  readonly label: string
  readonly hits: readonly FederatedHit[] | 'unavailable'
  readonly onRetry?: (() => void) | undefined
  readonly onActivate: (hit: FederatedHit) => void
}): ReactNode {
  return <section className="search-section" aria-label={`${label}命中`}>
    <h2>{label}</h2>
    {hits === 'unavailable'
      ? <p className="search-note" role="status">
          {`${label}数据源暂不可用，其他分类结果不受影响。`}
          {onRetry === undefined ? null : <> <button type="button" className="text-button" aria-label={`重试 ${label}`} onClick={onRetry}>重试</button></>}
        </p>
      : hits.length === 0
        ? <p className="search-note" role="status">{`没有${label}命中。`}</p>
        : <ul className="search-hits" role="listbox" aria-label={`${label}命中列表`}>
            {hits.map((hit) => <li key={`${hit.category}:${hit.id}`} className="search-hit" onClick={() => onActivate(hit)}>
              <strong>{hit.title}</strong>
              <small>{hit.subtitle}</small>
            </li>)}
          </ul>}
  </section>
}
