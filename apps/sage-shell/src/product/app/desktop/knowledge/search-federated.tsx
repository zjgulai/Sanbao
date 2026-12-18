/**
 * F05 (Figma 帧 26 · 2468:43 / 2426:767): 9-Category Unified Federated Search helpers & views.
 */
import type { KeyboardEvent, ReactNode } from 'react'
import { EXPERT_REGISTRY } from '../../../expert-registry.generated.js'
import type { DesktopArtifacts, DesktopMatterList, DesktopReadoutKnowledge } from '../client/client.js'
import { presetSkillCatalog } from '../extensions/preset-skills.js'
import { isImeComposing } from '../ui/keyboard-guards.js'
import type { DesktopSearchOutcome } from './search.js'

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
  readonly matterRef?: string | null
}

export interface FederatedWorkspaceItem {
  readonly workspaceId: string
  readonly title: string
  readonly path: string
}

export function renderHighlightedText(text: string, query: string): ReactNode {
  const trimmed = query.trim()
  if (trimmed === '' || text === '') return text
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  const parts = text.split(new RegExp(`(${escaped})`, 'giu'))
  if (parts.length <= 1) return text
  return parts.map((part, index) => (
    index % 2 === 1 && part !== ''
      ? <mark key={index} className="search-highlight">{part}</mark>
      : part
  ))
}

export interface FederatedSearchInputs {
  readonly readoutKnowledge?: DesktopReadoutKnowledge | undefined
  readonly artifacts?: DesktopArtifacts | undefined
  readonly matterList?: DesktopMatterList | undefined
  readonly workspaces?: readonly FederatedWorkspaceItem[] | undefined
  readonly onRetrySource?: (() => void) | undefined
  readonly onOpenPage?: ((page: string) => void) | undefined
  readonly onOpenMatter?: ((matterRef: string) => void) | undefined
  readonly onOpenWorkspace?: ((workspaceId: string) => void) | undefined
  readonly onOpenExpert?: ((expertId: string) => void) | undefined
  readonly onOpenKnowledgeBase?: ((baseId: string) => void) | undefined
  readonly onOpenArtifact?: ((artifactId: string) => void) | undefined
}

export function computeWorkspaceHits(
  query: string,
  workspaces?: readonly FederatedWorkspaceItem[],
): readonly FederatedWorkspaceItem[] {
  const needle = query.trim().toLowerCase()
  if (needle === '' || workspaces === undefined) return []
  return workspaces
    .filter((ws) => ws.title.toLowerCase().includes(needle) || ws.path.toLowerCase().includes(needle))
    .slice(0, 6)
}

export function computeFederatedHits(
  query: string,
  inputs: FederatedSearchInputs,
  workspaceScope: string | null = null,
) {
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
          .filter((b) => (workspaceScope === null || b.scope === 'user' || b.workspaceRefs.includes(workspaceScope))
            && (b.name.toLowerCase().includes(needle) || b.path.toLowerCase().includes(needle)))
          .slice(0, 10)
          .map((b) => ({
            id: b.baseId,
            title: b.name,
            subtitle: `${b.kind === 'mcp' && b.documentCount <= 0 ? '未知' : `${String(b.documentCount)} 条资料`}${b.citationEnabled === false ? ' · 引用关闭态' : ''}`,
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
          .filter((m) => m.partition === 'action'
            && (workspaceScope === null || m.workspaceRef === workspaceScope)
            && m.title.toLowerCase().includes(needle))
          .slice(0, 8)
          .map((m) => ({
            id: m.matterRef ?? m.title,
            title: m.title,
            subtitle: '收件待办',
            category: 'inbox' as const,
            ...(m.matterRef === null ? {} : { matterRef: m.matterRef }),
          }))

  return { knowledge, experts, skills, artifacts, inbox }
}

function dedupeHits(base: readonly FederatedHit[], extra: readonly FederatedHit[]): readonly FederatedHit[] {
  if (extra.length === 0) return base
  const seen = new Set(base.map((item) => item.id))
  const merged = [...base]
  for (const item of extra) {
    if (seen.has(item.id)) continue
    seen.add(item.id)
    merged.push(item)
  }
  return merged
}

export function mergeFederatedBackendHits(
  localHits: ReturnType<typeof computeFederatedHits>,
  outcome: DesktopSearchOutcome | undefined,
): ReturnType<typeof computeFederatedHits> {
  if (outcome === undefined || outcome.kind !== 'read') return localHits
  const backendKnowledge: readonly FederatedHit[] = (outcome.knowledgeHits ?? []).map((k) => ({
    id: k.id,
    title: k.kind === 'wiki' ? `[Wiki] ${k.title}` : k.title,
    subtitle: k.snippet,
    category: 'knowledge',
  }))
  const backendExperts: readonly FederatedHit[] = (outcome.expertHits ?? []).map((e) => ({
    id: e.id,
    title: e.title,
    subtitle: e.subtitle,
    category: 'expert',
  }))
  const backendInbox: readonly FederatedHit[] = (outcome.inboxHits ?? []).map((m) => ({
    id: m.id,
    title: m.title,
    subtitle: m.subtitle,
    category: 'inbox',
    ...(m.matterRef === undefined ? {} : { matterRef: m.matterRef }),
  }))

  return {
    ...localHits,
    knowledge: localHits.knowledge === 'unavailable'
      ? (backendKnowledge.length > 0 ? backendKnowledge : 'unavailable')
      : dedupeHits(localHits.knowledge, backendKnowledge),
    experts: dedupeHits(localHits.experts, backendExperts),
    inbox: localHits.inbox === 'unavailable'
      ? (backendInbox.length > 0 ? backendInbox : 'unavailable')
      : dedupeHits(localHits.inbox, backendInbox),
  }
}

export function FederatedSectionView({
  label,
  hits,
  onRetry,
  onActivate,
  activeIndex,
  baseIndex = 0,
  onSelect,
  highlightQuery = '',
}: {
  readonly label: string
  readonly hits: readonly FederatedHit[] | 'unavailable'
  readonly onRetry?: (() => void) | undefined
  readonly onActivate: (hit: FederatedHit) => void
  readonly activeIndex?: number | undefined
  readonly baseIndex?: number | undefined
  readonly onSelect?: ((index: number) => void) | undefined
  readonly highlightQuery?: string | undefined
}): ReactNode {
  const onOptionKeyDown = (event: KeyboardEvent<HTMLLIElement>, hit: FederatedHit) => {
    if (isImeComposing(event)) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onActivate(hit)
    }
  }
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
            {hits.map((hit, idx) => {
              const optionIndex = baseIndex + idx
              const interactive = activeIndex !== undefined
              const selected = interactive && activeIndex === optionIndex
              return <li key={`${hit.category}:${hit.id}`}
                role={interactive ? 'option' : undefined}
                aria-selected={interactive ? selected : undefined}
                data-option-index={interactive ? String(optionIndex) : undefined}
                tabIndex={interactive ? (selected ? 0 : -1) : 0}
                className={selected ? 'search-hit search-result-active' : 'search-hit'}
                onFocus={() => { if (interactive) onSelect?.(optionIndex) }}
                onClick={() => { if (interactive) onSelect?.(optionIndex); onActivate(hit) }}
                onKeyDown={(event) => onOptionKeyDown(event, hit)}>
                <strong>{renderHighlightedText(hit.title, highlightQuery)}</strong>
                <small>{renderHighlightedText(hit.subtitle, highlightQuery)}</small>
              </li>
            })}
          </ul>}
  </section>
}

export function activateFederatedHit(
  hit: { readonly id: string; readonly category: string; readonly matterRef?: string | null },
  deps: {
    readonly navigate: (page: any) => void
    readonly onOpenMatter?: ((matterRef: string) => void) | undefined
    readonly federated?: FederatedSearchInputs | undefined
  },
): void {
  if (hit.category === 'knowledge') {
    if (deps.federated?.onOpenKnowledgeBase !== undefined) deps.federated.onOpenKnowledgeBase(hit.id)
    else deps.navigate('知识中心')
  } else if (hit.category === 'expert') {
    if (deps.federated?.onOpenExpert !== undefined) deps.federated.onOpenExpert(hit.id)
    else deps.navigate('专家')
  } else if (hit.category === 'skill') {
    deps.navigate('扩展')
  } else if (hit.category === 'artifact') {
    if (deps.federated?.onOpenArtifact !== undefined) deps.federated.onOpenArtifact(hit.id)
    else deps.navigate('成果')
  } else if (hit.matterRef && deps.onOpenMatter !== undefined) {
    deps.onOpenMatter(hit.matterRef)
  } else if (!hit.id.startsWith('MSG-') && deps.onOpenMatter !== undefined) {
    deps.onOpenMatter(hit.id)
  } else {
    deps.navigate('收件')
  }
}

export function SearchFederatedAllView({
  pageHits,
  fedHits,
  onOpenPage,
  onActivate,
  onRetrySource,
  highlightQuery = '',
  workspaceHits,
  onOpenWorkspace,
}: {
  readonly pageHits: readonly { readonly candidate: { readonly id: string; readonly label: string }; readonly reason: string }[]
  readonly fedHits: ReturnType<typeof computeFederatedHits>
  readonly onOpenPage: (candidate: any) => void
  readonly onActivate: (hit: FederatedHit) => void
  readonly onRetrySource?: (() => void) | undefined
  readonly highlightQuery?: string | undefined
  readonly workspaceHits?: readonly FederatedWorkspaceItem[] | undefined
  readonly onOpenWorkspace?: ((workspaceId: string) => void) | undefined
}): ReactNode {
  return <div className="search-federated-all" aria-label="跨分类综合命中">
    {workspaceHits !== undefined && workspaceHits.length > 0 ? <section className="search-section" aria-label="工作区命中">
      <h2>工作区</h2>
      <ul className="search-hits">
        {workspaceHits.map((ws) => <li
          key={ws.workspaceId}
          className="search-hit"
          tabIndex={0}
          onClick={() => onOpenWorkspace?.(ws.workspaceId)}
          onKeyDown={(event) => {
            if (!isImeComposing(event) && (event.key === 'Enter' || event.key === ' ')) {
              event.preventDefault()
              onOpenWorkspace?.(ws.workspaceId)
            }
          }}
        >
          <strong>{renderHighlightedText(ws.title, highlightQuery)}</strong>
          <small>{renderHighlightedText(ws.path, highlightQuery)}</small>
        </li>)}
      </ul>
    </section> : null}
    {pageHits.length > 0 ? <section className="search-section" aria-label="快捷页面">
      <h2>页面直达</h2>
      <ul className="search-hits">
        {pageHits.slice(0, 4).map((hit) => <li key={hit.candidate.id} className="search-hit" onClick={() => onOpenPage(hit.candidate)}>
          <strong>{renderHighlightedText(hit.candidate.label, highlightQuery)}</strong><small>{hit.reason}</small>
        </li>)}
      </ul>
    </section> : null}
    {Array.isArray(fedHits.experts) && fedHits.experts.length > 0 ? <FederatedSectionView label="专家" hits={fedHits.experts} highlightQuery={highlightQuery} onActivate={onActivate} /> : null}
    {Array.isArray(fedHits.knowledge) && fedHits.knowledge.length > 0 ? <FederatedSectionView label="资料" hits={fedHits.knowledge} highlightQuery={highlightQuery} onRetry={onRetrySource} onActivate={onActivate} /> : null}
    {Array.isArray(fedHits.artifacts) && fedHits.artifacts.length > 0 ? <FederatedSectionView label="成果" hits={fedHits.artifacts} highlightQuery={highlightQuery} onRetry={onRetrySource} onActivate={onActivate} /> : null}
    {Array.isArray(fedHits.skills) && fedHits.skills.length > 0 ? <FederatedSectionView label="技能" hits={fedHits.skills} highlightQuery={highlightQuery} onActivate={onActivate} /> : null}
    {Array.isArray(fedHits.inbox) && fedHits.inbox.length > 0 ? <FederatedSectionView label="收件" hits={fedHits.inbox} highlightQuery={highlightQuery} onRetry={onRetrySource} onActivate={onActivate} /> : null}
  </div>
}
