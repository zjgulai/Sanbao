import { resolveExpertSealDomain, type ExpertSealDomainId } from '../../../experts/expert-seal-palette.js'
import { EXPERT_PRESET_BUNDLES } from '../../../experts/expert-skill-bundles.js'
import type { ExpertDeliverableWorkflow } from '../../../commerce/overseas-commerce-engine.js'
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'

import { EXPERT_REGISTRY, type ExpertRecord } from '../../../expert-registry.generated.js'
import type { DesktopMatterList, DesktopReadoutKnowledge } from '../client/client.js'
import type { DesktopAgentPresetMetrics } from '../settings/route-metrics-parsers.js'
import { readDesktopMcpServers, type DesktopMcpServer } from '../extensions/mcp-actions.js'
import { fetchCustomExperts, fetchExpertTeams, type CustomExpertEntry } from './expert-directory.js'
import { resolveActiveExpertKnowledgeBaseIds } from './expert-kb-bridge.js'
import { ExpertProfileView, KIND_LABEL, type ProfileTab } from './expert-profile-view.js'
import { fetchBusinessProfile, recommendExpertsForProfile, type BusinessProfile } from './expert-recommendations.js'
import { EXPERT_RUNTIME_LABEL, expertRuntimeState, resolveExpertPresetMetric, type DesktopExpertRoster } from './expert-runtime-state.js'
import { resolveExpertAvatarUrl, useActiveSageStyle } from '../ui/expert-avatar.js'
import {
  BUSINESS_SCENARIO_CATEGORIES,
  listScenariosForExpert,
  type BusinessScenarioId,
} from '../../../../domain/business-scenarios-catalog.js'
import { useDesktopCopy, useDesktopLocale } from '../ui/i18n.js'
import { Icon } from '../ui/icons.js'
import { isImeComposing } from '../ui/keyboard-guards.js'
import { StatusDot } from '../ui/atelier-primitives.js'
import { PageHeader } from '../ui/page-header.js'
import { SegmentedControl } from '../ui/segmented-control.js'

const SEAL_DOMAIN_FILTERS: readonly { readonly id: ExpertSealDomainId; readonly label: string }[] = [
  { id: 1, label: 'D1 枢机' },
  { id: 2, label: 'D2 格物' },
  { id: 3, label: 'D3 通济' },
  { id: 4, label: 'D4 远航' },
  { id: 5, label: 'D5 守正' },
  { id: 6, label: 'D6 灵枢' },
]

export interface ExpertsPageProps {
  /** Option B: clicking 对话 on an expert card or profile view pre-fills the composer draft and
   *  navigates to 新任务, reusing the real session send flow. When omitted (e.g. isolated unit
   *  mounts), the control stays disabled and references #expert-catalogue-note. */
  readonly onStartChat?: (expert: ExpertRecord, promptText: string, agentPreset?: string, boundBaseIds?: readonly string[]) => void
  readonly onStartDeliverableWorkflow?: (expert: ExpertRecord, workflow: ExpertDeliverableWorkflow) => void
  readonly onOpenTeams?: () => void
  readonly onOpenNetwork?: () => void
  readonly onCreateExpert?: () => void
  readonly onAskAssistant?: () => void
  /** A09 D21: the live preset roster behind the 可运行/仅目录/未核验 marker; absent keeps 未核验. */
  readonly expertRoster?: DesktopExpertRoster
  readonly agentPresetMetrics?: DesktopAgentPresetMetrics | null
  readonly readoutKnowledge?: DesktopReadoutKnowledge
  readonly mcpServers?: readonly DesktopMcpServer[]
  readonly matterList?: DesktopMatterList
  readonly onOpenMatter?: (matterRef: string) => void
  readonly onKnowledgeChanged?: () => void
  readonly onOpenConnectorSetup?: (baseId: string) => void
  readonly initialExpertId?: string | null
  readonly onConsumedInitialExpert?: () => void
  /** ADR-0709 (SANBAO-46): optional onboarding business profile; omitted -> read from settings. */
  readonly businessProfile?: BusinessProfile | null
}

export function buildExpertAssignmentPrompt(expert: ExpertRecord): string {
  const bundle = EXPERT_PRESET_BUNDLES[expert.id]
  const skillSuffix = bundle !== undefined && bundle.coreSkills.length > 0
    ? `（推荐挂载专属技能包 [${bundle.presetId}]：${bundle.coreSkills.slice(0, 4).join('、')}）`
    : ''
  return `请以「${expert.title}（${expert.alias}）」的岗位职责协助我：${expert.mission}。请先帮我梳理目标、可用资源与关键约束，并列出下一步需要确认的取舍。${skillSuffix}`
}

// Catalogue metadata is not an active Preset, organization membership or execution grant.
function ExpertCard({
  expert,
  custom,
  activeStyle,
  agentPresetMetrics,
  expertRoster,
  readoutKnowledge,
  onStartChat,
  onSelect,
}: {
  readonly expert: ExpertRecord
  readonly custom: boolean
  readonly activeStyle: ReturnType<typeof useActiveSageStyle>
  readonly agentPresetMetrics: DesktopAgentPresetMetrics | null | undefined
  readonly expertRoster: DesktopExpertRoster | undefined
  readonly readoutKnowledge: DesktopReadoutKnowledge | undefined
  readonly onStartChat: ExpertsPageProps['onStartChat']
  readonly onSelect: (expertId: string) => void
}): ReactNode {
  const presetMetric = resolveExpertPresetMetric(expert.id, agentPresetMetrics)
  const traits = expert.traits ?? []
  const sealDomain = String(resolveExpertSealDomain(expert.id))
  return <li className="expert-card sg-employee-card" data-expert-id={expert.id} data-role-kind={expert.roleKind}
    onClick={(event) => {
      if ((event.target as HTMLElement).closest('button, a, input, select, textarea, [role="button"], [role="link"]') !== null) return
      onSelect(expert.id)
    }}>
    <div className="expert-card-main">
      <div className="sg-identity">
        <button type="button" className="sg-avatar expert-directory-avatar expert-mineral-seal"
          data-seal-domain={sealDomain}
          data-avatar-kind="expert"
          aria-label={`查看${expert.alias}资料`}
          onClick={() => onSelect(expert.id)}>
          {custom
            ? <span className="expert-avatar-initial expert-mineral-seal is-fallback" data-seal-domain={sealDomain} data-avatar-kind="expert" aria-hidden="true"><span className="expert-seal-glyph">{Array.from(expert.alias.trim())[0] ?? '专'}</span></span>
            : <img className="expert-avatar expert-mineral-seal" data-seal-domain={sealDomain} data-avatar-kind="expert" src={resolveExpertAvatarUrl(expert.id, activeStyle, expert.avatar)} alt="" width={32} height={32} decoding="async" />}
        </button>
        <div className="sg-identity-text">
          <div className="expert-card-head-row">
            <h3 className="expert-role-heading">{expert.alias}</h3>
            <span className="expert-domain-dot" data-domain-dot={sealDomain} data-seal-domain={sealDomain} aria-hidden="true" />
          </div>
          <span className="expert-role-caption expert-alias sg-employee-name">{expert.title}</span>
          <span className="expert-title sg-sr-only">{custom ? '自建专家' : KIND_LABEL[expert.roleKind]} · {expert.title}</span>
        </div>
      </div>
      <p className="expert-mission sg-mission">{expert.mission}</p>
      {traits.length === 0 ? null
        : <div className="sg-traits expert-traits" role="group" aria-label={`${expert.alias}能力标签`}>
          {traits.map(trait => <span key={trait} className="sg-trait">{trait}</span>)}
        </div>}
    </div>
    <div className="expert-actions">
      <span className="sg-tag expert-runtime-tag" data-runtime-state={expertRuntimeState(expert.id, expertRoster)}>{EXPERT_RUNTIME_LABEL[expertRuntimeState(expert.id, expertRoster)]}</span>
      {presetMetric !== null && presetMetric.turns > 0 ? <span className="sg-tag expert-turn-tag">{`${String(presetMetric.turns)} 轮`}</span> : null}
      <button type="button" className="sg-button expert-chat-button"
        disabled={onStartChat === undefined}
        aria-label={`与 ${expert.alias} 对话`}
        aria-describedby="expert-catalogue-note"
        onClick={() => {
          const ids = resolveActiveExpertKnowledgeBaseIds(expert.id, readoutKnowledge)
          onStartChat?.(expert, buildExpertAssignmentPrompt(expert), EXPERT_PRESET_BUNDLES[expert.id]?.presetId, ...(ids.length === 0 ? [] : [ids]))
        }}>
        <Icon name="chat" size={16} />对话
      </button>
    </div>
  </li>
}

export function ExpertsPage({ onStartChat, onStartDeliverableWorkflow, onOpenTeams, onOpenNetwork, onCreateExpert, onAskAssistant, expertRoster, agentPresetMetrics, readoutKnowledge, mcpServers, matterList, onOpenMatter, onKnowledgeChanged, onOpenConnectorSetup, initialExpertId, onConsumedInitialExpert, businessProfile }: ExpertsPageProps = {}): ReactNode {
  const locale = useDesktopLocale()
  const copy = useDesktopCopy()
  const activeStyle = useActiveSageStyle()
  const [query, setQuery] = useState('')
  const [directoryView, setDirectoryView] = useState<'recommended' | 'all' | 'custom'>('recommended')
  const [kind, setKind] = useState<'all' | ExpertRecord['roleKind'] | 'custom'>('all')
  const [domain, setDomain] = useState('all')
  const [sealDomainFilter, setSealDomainFilter] = useState<'all' | ExpertSealDomainId>('all')
  const [scenarioFilter, setScenarioFilter] = useState<'all' | BusinessScenarioId>('all')
  const [scenarioOpen, setScenarioOpen] = useState(false)
  const [teamCount, setTeamCount] = useState(0)
  const [selectedExpertId, setSelectedExpertId] = useState<string | null>(initialExpertId ?? null)
  const [profileTab, setProfileTab] = useState<ProfileTab>('overview')
  const [createNoticeOpen, setCreateNoticeOpen] = useState(false)
  const [customExperts, setCustomExperts] = useState<readonly CustomExpertEntry[]>([])
  const [loadedMcpServers, setLoadedMcpServers] = useState<readonly DesktopMcpServer[]>([])
  const [loadedBusinessProfile, setLoadedBusinessProfile] = useState<BusinessProfile | null>(null)
  const createRootRef = useRef<HTMLDivElement>(null)
  const createTriggerRef = useRef<HTMLButtonElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (initialExpertId !== undefined && initialExpertId !== null && initialExpertId !== '') {
      setProfileTab('overview')
      setSelectedExpertId(initialExpertId)
      onConsumedInitialExpert?.()
    }
  }, [initialExpertId, onConsumedInitialExpert])

  useEffect(() => {
    if (selectedExpertId === null || mcpServers !== undefined || readoutKnowledge?.state !== 'read') return
    let active = true
    void readDesktopMcpServers().then((cat) => {
      if (active && cat.state === 'read') setLoadedMcpServers(cat.servers)
    })
    return () => { active = false }
  }, [selectedExpertId, mcpServers, readoutKnowledge])

  useEffect(() => {
    let live = true
    void fetchCustomExperts().then((rows) => {
      if (!live) return
      // 同值短路：空目录不触发重渲染，避免测试与运行期的无效更新。
      setCustomExperts((current) => current.length === rows.length
        && current.every((entry, index) => entry.expertId === rows[index]?.expertId) ? current : rows)
    })
    if (onOpenTeams !== undefined) {
      void fetchExpertTeams().then((rows) => { if (live) setTeamCount(rows.length) })
    }
    return () => { live = false }
  }, [])

  useEffect(() => {
    if (businessProfile !== undefined) return
    let live = true
    void fetchBusinessProfile().then((profile) => {
      if (live && profile !== null) setLoadedBusinessProfile(profile)
    })
    return () => { live = false }
  }, [businessProfile])

  useEffect(() => {
    if (!createNoticeOpen) return
    const handleOutside = (event: Event) => {
      if (event.target instanceof Node && !createRootRef.current?.contains(event.target)) {
        setCreateNoticeOpen(false)
      }
    }
    const handleKey = (event: globalThis.KeyboardEvent) => {
      if (isImeComposing(event)) return
      if (event.key === 'Escape') {
        event.preventDefault()
        setCreateNoticeOpen(false)
        createTriggerRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', handleOutside)
    document.addEventListener('click', handleOutside)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('pointerdown', handleOutside)
      document.removeEventListener('click', handleOutside)
      document.removeEventListener('keydown', handleKey)
    }
  }, [createNoticeOpen])

  // 自建专家是目录条目（USR- id，expert-directory store），与内置注册表分开持久化但同页可查。
  // 映射到 ExpertRecord 只为复用卡片/资料渲染；avatar 留空走首字兜底，不借用他人形象。
  const customRecords: readonly ExpertRecord[] = customExperts.map((entry) => ({
    id: entry.expertId,
    roleKind: 'AGT',
    group: entry.group,
    alias: entry.name,
    title: entry.role,
    mission: entry.duty,
    personality: entry.style,
    traits: entry.skills.slice(0, 2),
    avatar: '',
    designStatus: 'design_only',
  }))
  const customIds = new Set(customExperts.map((entry) => entry.expertId))
  const directoryExperts: readonly ExpertRecord[] = [...EXPERT_REGISTRY.experts, ...customRecords]

  const q = query.trim().toLocaleLowerCase()
  const kindPool = directoryExperts.filter(expert =>
    kind === 'custom' ? customIds.has(expert.id) : kind === 'all' || expert.roleKind === kind)
  // 经营域只对内置 AGT 有定义（MGT 的 group 为 null，自建专家的 group 是用户声明值，
  // 两者都不进入域选项，避免把声明值当成注册表域）。
  const isRegistryDomainExpert = (expert: ExpertRecord) =>
    expert.roleKind === 'AGT' && expert.group !== null && !customIds.has(expert.id)
  const domainOptions = kindPool.reduce<readonly { readonly group: string; readonly count: number }[]>((acc, expert) => {
    if (!isRegistryDomainExpert(expert)) return acc
    const existing = acc.find((item) => item.group === expert.group)
    return existing === undefined
      ? [...acc, { group: expert.group!, count: 1 }]
      : acc.map((item) => item.group === expert.group ? { ...item, count: item.count + 1 } : item)
  }, [])
  const experts = kindPool.filter(expert => {
    if (domain !== 'all' && !(isRegistryDomainExpert(expert) && expert.group === domain)) return false
    if (sealDomainFilter !== 'all' && resolveExpertSealDomain(expert.id) !== sealDomainFilter) return false
    if (scenarioFilter !== 'all' && !listScenariosForExpert(expert.id).some((entry) => entry.category.id === scenarioFilter)) {
      return false
    }
    return [expert.id, expert.alias, expert.title, expert.mission, expert.group, expert.personality, ...(expert.traits ?? [])]
      .some(value => value?.toLocaleLowerCase().includes(q))
  })
  const managers = directoryExperts.filter((expert) => expert.roleKind === 'MGT').length
  const agents = directoryExperts.filter((expert) => expert.roleKind === 'AGT').length
  const total = directoryExperts.length
  const builtinTotal = EXPERT_REGISTRY.counts.total
  // 分节顺序取过滤后列表的首次出现序：注册表顺序即 管理身份 → 经营域 → 自建专家。
  const expertSections = experts.reduce<readonly { readonly label: string; readonly members: readonly ExpertRecord[] }[]>((acc, expert) => {
    const label = customIds.has(expert.id) ? '自建专家' : expert.group ?? '管理身份'
    const existing = acc.find((section) => section.label === label)
    return existing === undefined
      ? [...acc, { label, members: [expert] }]
      : acc.map((section) => section.label === label ? { ...section, members: [...section.members, expert] } : section)
  }, [])
  const filtering = query.trim() !== '' || kind !== 'all' || domain !== 'all' || sealDomainFilter !== 'all' || scenarioFilter !== 'all'
  const activeBusinessProfile = businessProfile === undefined ? loadedBusinessProfile : businessProfile
  const recommendedExperts = directoryView !== 'recommended' || activeBusinessProfile === null || filtering
    ? []
    : recommendExpertsForProfile(activeBusinessProfile, directoryExperts.filter((expert) => !customIds.has(expert.id)))
  const filterNames = locale === 'en'
    ? { all: 'All', mgt: 'Management', agt: 'Specialists', custom: 'Created', teams: 'Teams' }
    : { all: '全部', mgt: '管理身份', agt: '岗位专家', custom: '我创建的', teams: '协作团队' }
  const filters = [
    { kind: 'all', name: filterNames.all, count: total, label: `${filterNames.all} ${total}` },
    { kind: 'MGT', name: filterNames.mgt, count: managers, label: `${filterNames.mgt} ${managers}` },
    { kind: 'AGT', name: filterNames.agt, count: agents, label: `${filterNames.agt} ${agents}` },
    { kind: 'custom', name: filterNames.custom, count: customExperts.length, label: `${filterNames.custom} ${customExperts.length}` },
  ] as const
  const activeScenario = scenarioFilter === 'all'
    ? undefined
    : BUSINESS_SCENARIO_CATEGORIES.find((category) => category.id === scenarioFilter)
  const scenarioPillLabel = activeScenario === undefined
    ? copy.scenarios.allScenarios
    : (locale === 'en' ? activeScenario.shortNameEn : activeScenario.nameZh)

  const selectedExpert = selectedExpertId === null
    ? undefined
    : directoryExperts.find((entry) => entry.id === selectedExpertId)

  if (selectedExpert !== undefined) {
    return <ExpertProfileView
      expert={selectedExpert}
      directoryExperts={directoryExperts}
      customExperts={customExperts}
      customIds={customIds}
      profileTab={profileTab}
      onProfileTabChange={setProfileTab}
      onBack={() => { setProfileTab('overview'); setSelectedExpertId(null) }}
      onSelectPeer={(peerId) => { setProfileTab('overview'); setSelectedExpertId(peerId) }}
      promptText={buildExpertAssignmentPrompt(selectedExpert)}
      {...(expertRoster === undefined ? {} : { expertRoster })}
      {...(agentPresetMetrics === undefined ? {} : { agentPresetMetrics })}
      {...(readoutKnowledge === undefined ? {} : { readoutKnowledge })}
      mcpServers={mcpServers ?? loadedMcpServers}
      {...(matterList === undefined ? {} : { matterList })}
      {...(onOpenMatter === undefined ? {} : { onOpenMatter })}
      {...(onStartChat === undefined ? {} : { onStartChat })}
      {...(onStartDeliverableWorkflow === undefined ? {} : { onStartDeliverableWorkflow })}
      {...(onKnowledgeChanged === undefined ? {} : { onKnowledgeChanged })}
      {...(onOpenConnectorSetup === undefined ? {} : { onOpenConnectorSetup })}
      onCustomExpertsChanged={setCustomExperts}
    />
  }

  return <section className="experts-page" aria-label="专家">
    <div className="experts-header-block">
      <PageHeader
        title="专家"
        count={`内置专家 ${builtinTotal}${customExperts.length === 0 ? '' : ` · 自建 ${customExperts.length}`}`}
        subtitle={copy.experts.directorySubtitle}
        subtitleId="expert-catalogue-note"
        infoTooltip={`内置 ${String(builtinTotal)} 席为设计目录，按职责分组且不代表运行时授权。自建专家（USR-*）仅保存在本机专家目录，与内置注册表互不影响。`}
        infoTooltipLabel="专家目录说明"
        className="experts-header"
        showZone0={false}
        secondaryActions={<div className="experts-header-actions" ref={createRootRef}>
          <StatusDot tone="success" label="已就绪" />
          <label className="experts-search sg-input-wrap">
            <span className="sg-sr-only">搜索专家</span>
            <Icon name="search" size={16} />
            <input ref={searchInputRef} type="search" aria-label="搜索专家" placeholder="搜索名称、职责或技能"
              value={query} onChange={event => setQuery(event.currentTarget.value)} />
          </label>
          {onOpenNetwork === undefined ? null
            : <button type="button" className="text-button" aria-label="专家协作网络" onClick={onOpenNetwork}>协作网络</button>}
          {onCreateExpert !== undefined
            ? <button ref={createTriggerRef} type="button" className="sg-create"
              aria-label="新建专家" aria-describedby="expert-catalogue-note" onClick={onCreateExpert}>
              <Icon name="plus" size={18} />新建专家
            </button>
            : <>
              <button ref={createTriggerRef} type="button" className="sg-create"
                aria-label="新建专家" aria-expanded={createNoticeOpen} aria-controls="expert-create-notice"
                aria-describedby="expert-catalogue-note"
                onClick={() => setCreateNoticeOpen((open) => !open)}
                onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
                  if (event.key === 'Escape' && createNoticeOpen) {
                    event.preventDefault()
                    setCreateNoticeOpen(false)
                  }
                }}>
                <Icon name="plus" size={18} />新建专家
              </button>
              {createNoticeOpen
                ? <section className="sg-popover" id="expert-create-notice" role="status" aria-label="新建专家说明">
                  <strong>暂未开放</strong>
                  <p>可先与内置专家对话。</p>
                </section>
                : null}
            </>}
        </div>}
      />
      <div className="experts-tabs-row">
        <SegmentedControl
          className="experts-segmented"
          label="专家视图切换"
          value={directoryView}
          options={[
            { value: 'recommended', label: '推荐置顶', ariaLabel: '推荐置顶' },
            { value: 'all', label: `全部 ${String(builtinTotal)} 席`, ariaLabel: `全部 ${String(builtinTotal)} 席` },
            { value: 'custom', label: '我的自建', ariaLabel: '我的自建' },
          ]}
          onChange={(next) => {
            setDirectoryView(next)
            setDomain('all')
            setSealDomainFilter('all')
            setKind(next === 'custom' ? 'custom' : 'all')
          }}
        />
        <div className="experts-domain-dots" role="group" aria-label="按六域印记筛选">
          <button
            type="button"
            className="experts-domain-dot-btn"
            aria-pressed={sealDomainFilter === 'all'}
            onClick={() => setSealDomainFilter('all')}>
            全部
          </button>
          {SEAL_DOMAIN_FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              className="experts-domain-dot-btn"
              aria-pressed={sealDomainFilter === item.id}
              onClick={() => setSealDomainFilter(sealDomainFilter === item.id ? 'all' : item.id)}>
              <span className="expert-domain-dot" data-seal-domain={String(item.id)} aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="experts-subfilters">
        <div className="experts-filters sg-tabs" role="group" aria-label="专家类别">
          {filters.map(filter => <button key={filter.kind} type="button" className="experts-filter-tab"
            aria-label={filter.label}
            aria-pressed={kind === filter.kind}
            onClick={() => {
              setKind(filter.kind)
              if (filter.kind === 'custom') setDirectoryView('custom')
              else if (directoryView === 'custom') setDirectoryView('all')
              if (filter.kind === 'MGT' || filter.kind === 'custom') setDomain('all')
            }}>
            <span>{filter.name}</span>
            <span className="experts-filter-count">{filter.count}</span>
          </button>)}
          {onOpenTeams === undefined ? null
            : <button type="button" className="experts-filter-tab" aria-label="专家团队" onClick={onOpenTeams}>
              <span>{filterNames.teams}</span>
              <span className="experts-filter-count">{teamCount}</span>
            </button>}
        </div>
        <div className="experts-tools-side">
          <div className="experts-scenario-filter">
            <button type="button" className="experts-filter-pill" aria-expanded={scenarioOpen}
              aria-haspopup="true" onClick={() => setScenarioOpen((open) => !open)}>
              {locale === 'en' ? `Scenario: ${scenarioPillLabel}` : `场景：${scenarioPillLabel}`}
            </button>
            <div className="experts-scenario-popover" hidden={!scenarioOpen}>
              <div className="sg-facet-row" role="group"
                aria-label={locale === 'en' ? 'Filter experts by business scenario' : '按经营场景筛选专家'}>
                <button type="button" className="sg-facet-chip" aria-pressed={scenarioFilter === 'all'}
                  onClick={() => { setScenarioFilter('all'); setScenarioOpen(false) }}>
                  {copy.scenarios.allScenarios}
                </button>
                {BUSINESS_SCENARIO_CATEGORIES.map((category) => (
                  <button key={category.id} type="button" className="sg-facet-chip"
                    aria-pressed={scenarioFilter === category.id}
                    onClick={() => { setScenarioFilter(category.id); setScenarioOpen(false) }}>
                    {locale === 'en' ? category.shortNameEn : category.nameZh}
                  </button>
                ))}
              </div>
            </div>
          </div>
          {domainOptions.length === 0 ? null
            : <label className="experts-domain-pill">
              <span>{locale === 'en' ? 'Domain:' : '领域：'}</span>
              <select className="experts-domain-filter" aria-label="按经营域筛选" value={domain}
                onChange={(event) => setDomain(event.target.value)}>
                <option value="all">全部经营域</option>
                {domainOptions.map((item) => <option key={item.group} value={item.group}>{item.group}（{item.count}）</option>)}
              </select>
            </label>}
        </div>
      </div>
    </div>
    <div className="experts-body">
      <section className="sg-assistant-card" aria-label={locale === 'en' ? 'Sage Assistant' : 'Sage 助手'}>
        <div className="sg-assistant-main">
          <div className="sg-assistant-avatar" aria-hidden="true">S</div>
          <div className="sg-assistant-copy">
            <div className="sg-assistant-title-row">
              <h2>{locale === 'en' ? 'Sage Assistant' : 'Sage 助手'}</h2>
              <span className="sg-assistant-badge">{locale === 'en' ? 'Fallback lead' : '兜底主责'}</span>
            </div>
            <p>{locale === 'en'
              ? "Not sure who to ask? Hand it to me: I clarify the goal, split the task, and invite the right specialists."
              : '不确定找谁时交给我：理解需求、拆解任务，再邀请合适的专家。'}</p>
          </div>
        </div>
        <button type="button" className="sg-button sg-assistant-chat"
          aria-label={locale === 'en' ? 'Ask Sage Assistant' : '去问 Sage 助手'}
          disabled={onAskAssistant === undefined}
          onClick={onAskAssistant}>
          {locale === 'en' ? 'Chat' : '对话'}
        </button>
      </section>
      <p className={filtering ? 'experts-result-count' : 'experts-result-count sg-sr-only'} role="status" aria-live="polite">显示 {experts.length} 位专家</p>
      {experts.length === 0
        ? <div className="experts-empty sg-empty">
          <Icon name="search" size={32} />
          <h3>没有匹配的专家</h3>
          <p>试试其他名称、岗位或使命。</p>
          <button type="button" className="text-button sg-button-secondary"
            aria-label="清空搜索" onClick={() => { setQuery(''); setKind('all'); setDirectoryView('recommended'); setDomain('all'); setSealDomainFilter('all'); setScenarioFilter('all') }}>清空搜索</button>
        </div>
        : <div className="experts-sections" aria-label="专家目录">
          {recommendedExperts.length > 0
            ? <section className="experts-group experts-recommended" aria-label="推荐专家">
              <h2 className="experts-group-title">推荐专家<span className="experts-group-count">{recommendedExperts.length} 位</span></h2>
              <ul className="experts-grid" aria-label="推荐专家">
                {recommendedExperts.map((expert) => <ExpertCard key={`recommended-${expert.id}`} expert={expert}
                  custom={customIds.has(expert.id)} activeStyle={activeStyle} agentPresetMetrics={agentPresetMetrics}
                  expertRoster={expertRoster} readoutKnowledge={readoutKnowledge} onStartChat={onStartChat}
                  onSelect={(id) => { setProfileTab('overview'); setSelectedExpertId(id) }} />)}
              </ul>
            </section>
            : null}
          {expertSections.map((section) => <section key={section.label} className="experts-group" aria-label={section.label}>
            <h2 className="experts-group-title">{section.label}<span className="experts-group-count">{section.members.length} 位</span></h2>
            <ul className="experts-grid" aria-label={`${section.label}专家`}>
              {section.members.map((expert) => <ExpertCard key={expert.id} expert={expert}
                custom={customIds.has(expert.id)} activeStyle={activeStyle} agentPresetMetrics={agentPresetMetrics}
                expertRoster={expertRoster} readoutKnowledge={readoutKnowledge} onStartChat={onStartChat}
                onSelect={(id) => { setProfileTab('overview'); setSelectedExpertId(id) }} />)}
            </ul>
          </section>)}
        </div>}
    </div>
  </section>
}
